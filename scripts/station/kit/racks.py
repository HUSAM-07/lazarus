"""Rack fronts at ISPR size: 1.054 m wide; what shows between the standoffs is 1.62 m high. Origin at the middle of the face, z = 0 the
rack's front plane, up = +y. Every rack: rack(kind, id, code, seed) → Group. Kinds: express, stowage, soft, avionics, power, air, freezer,
window, glovebox, quarters."""
import math
import numpy as np
from mathutils import Matrix, Vector
from .geo import Geo, bar, box, circle, euler, lathe, place, prism, rect, rects, tube
from .gear import _locker, audio_unit, fire_locker, mask_locker, outlet_panel, small_box, warning_panel
from .parts import *
from .parts import _louvre
from .scene import Group, part, rng, unique
from .soft import _web, bag, bungee, cover, net, zipbag

W, H = 1.054, 1.62
IW = 0.968  # between the posts


def frame(code="", h=H, back=-0.32):
    """Posts with seat track on both sides, sills top and bottom, a dark box behind."""
    g = Group("rack")
    for s in (-1, 1):
        g.add(post(h, 0.04, 0.05), s * (W / 2 - 0.021), 0, -0.05)
        g.add(track(h - 0.02), s * (W / 2 - 0.021), 0, 0)
        g.add(plate(0.3, h, 0.002, 0, "steel-dark", 0), s * (W / 2 - 0.041), 0, back + 0.15, ry=-90 * s, res=0.12)
        g.add(box(IW, 0.028, 0.045, "alu", 0.0015), 0, s * (h / 2 - 0.014), -0.046)
    g.add(plate(W, h, 0.002, 0, "steel-dark", 0), 0, 0, back, res=0.12)
    if code:
        place_label(g, code, W / 2 - 0.115, h / 2 - 0.014, 0.0004, 0.0125)
    return g


# ---------------------------------------------------------------- EXPRESS
def _inside(g, w, h, d, mat="grey"):
    """An open box behind a door."""
    g.add(plate(w, h, 0.001, 0, mat, 0), 0, 0, -d, res=0.12)
    for s in (-1, 1):
        g.add(plate(d, h, 0.001, 0, mat, 0), s * w / 2, 0, -d / 2, ry=-90 * s, res=0.12)
        g.add(plate(w, d, 0.001, 0, mat, 0), 0, s * h / 2, -d / 2, rx=90 * s, res=0.12)


def locker(id, w=0.476, h=0.254, seed=0, title="", mat="white", opens=True, code=""):
    """Middeck locker: a door on a side hinge, two latches, its load's label."""
    R = rng(seed)
    g = Group("mdl")
    g.add(plate(w, h, 0.022, 0.004, "alu", 0.0012, holes=(("r", 0, 0, w - 0.026, h - 0.026, 0.003),)), 0, 0, -0.016)
    iw, ih = round(w - 0.032, 4), round(h - 0.032, 4)
    _in = g.inside(id)
    _inside(_in, iw, ih, 0.24, "white")
    for i in range(3):  # what is in it: foam with things in cut-outs
        _in.add(box(iw * 0.3, ih * 0.86, 0.1, "foam", 0.006, r=0.012), (i - 1) * iw * 0.32, 0, -0.238, res=0.12)
    d = Group()
    d.add(plate(iw, ih, 0.012, 0.004, mat, 0.0016), iw / 2, 0, 0)
    d.add(plate(iw - 0.05, ih - 0.05, 0.0016, 0.006, mat, 0.0012), iw / 2, 0, 0.012)
    d.add(pull(0.1, 0.03, 0.004), iw - 0.07, 0.0, 0.0136, rz=90)
    if title:
        d.label(title, iw * 0.38, ih * 0.27, 0.014, h=0.0085)
    part_label(d, iw * 0.24, -ih * 0.1, 0.014, (f"P/N {R.randint(100, 999)}-{R.randint(10000, 99999)}", f"S/N {R.randint(1000, 9999)}", f"MASS {R.randint(9, 31)}.{R.randint(0, 9)} kg"), 0.0024)
    for i in range(R.randint(1, 4)):
        stick(d, R, (iw * 0.35, iw * 0.7), (-ih * 0.36, -ih * 0.18), 0.0136, mat=R.choice(("velcro", "velcro", "velcro-blue")), turns=(0, 0, 90))
    for y in (-ih * 0.33, ih * 0.33):
        g.add(hinge(0.045), -iw / 2 - 0.002, y, 0.006, rz=90)
    if opens and id:
        g.control(id, "door", d, -iw / 2, 0, 0, axis=(0, -1, 0), range=(0, 112), detents=[0, 112], shape="wrap", at=(iw - 0.07, 0, 0.0436), out=(0, 0, 1), along=(0, 1, 0), radius=0.004,
                  label=(title or "Locker").replace("\n", " ") + " door")
    else:
        g.add(d, -iw / 2, 0, 0)
    for y in (-ih * 0.3, ih * 0.3):
        if id:
            latch(g, f"{id}:latch{'+' if y > 0 else '-'}", iw / 2 + 0.002, y, 0.0136 - 0.001, 90, "Locker latch")
        else:
            g.add(latch_base(), iw / 2 + 0.002, y, 0.0126, rz=90)
            g.add(latch_lever(), M=place(iw / 2 + 0.002, y, 0.0126, rz=90) @ place(0, 0.014, 0.0075))
    if code:
        g.label(code, -w / 2 + 0.035, h / 2 - 0.007, 0.0064, h=0.0052)
    return g


def payload(id, w=0.476, h=0.254, seed=0, title="BIOCULTURE 3", mat="alu-cast", page="payload"):
    """An experiment in a locker's place: display, fan screen, connectors, switches."""
    R = rng(seed)
    g = Group("payload")
    g.add(plate(w, h, 0.018, 0.004, "alu", 0.0012, holes=(("r", 0, 0, w - 0.03, h - 0.03, 0.003),)), 0, 0, -0.014)
    g.add(plate(w - 0.034, h - 0.034, 0.004, 0.003, mat, 0.001), 0, 0, 0)
    dark = mat in ("black", "black-anod", "grey-dark", "blue-paint", "green", "blue-anod-dark")
    ink = "#e9e9e4" if dark else "#15171a"
    z = 0.004
    g.label(title, -w * 0.22, h * 0.36, z + 0.0004, h=0.0095, color=ink, w=w * 0.5)
    g.add(plate(0.112, 0.074, 0.006, 0.004, "black", 0.0012, holes=(("r", 0, 0, 0.096, 0.058, 0.002),)), -w * 0.27, h * 0.09, z)
    g.add(plate(0.096, 0.058, 0.0003, 0, "glass-dark", 0), -w * 0.27, h * 0.09, z + 0.0008)
    g.screen(page, 0.094, 0.056, -w * 0.27, h * 0.09, z + 0.0016)
    for i in range(4):
        x = -w * 0.27 - 0.04 + i * 0.027
        if id:
            button(g, f"{id}:key{i}", x, -h * 0.13, z, f"{title} F{i + 1}".replace("\n", " "), 0.017, 0.014, "plastic-white")
        else:
            g.add(button_bezel(0.017, 0.014), x, -h * 0.13, z)
            g.add(button_cap(0.0122, 0.0101, "plastic-white"), x, -h * 0.13, z)
        g.label(f"F{i + 1}", x, -h * 0.185, z + 0.0004, h=0.003, color=ink)
    g.add(plate(0.13, 0.13, 0.003, 0.008, "mesh-black", 0.0008), w * 0.22, h * 0.08, z)
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(screw(0.0028), w * 0.22 + sx * 0.058, h * 0.08 + sy * 0.058, z + 0.003)
    for i in range(4):
        g.add(R.choice((connector, socket, connector, dust_cap))(0.0115), -w * 0.02 + i * 0.05, -h * 0.33, z)
        g.label(f"J{i + 1}", -w * 0.02 + i * 0.05, -h * 0.245, z + 0.0004, h=0.0034, color=ink)
    if id:
        toggle(g, f"{id}:pwr", -w * 0.4, -h * 0.33, z, f"{title} power".replace("\n", " "), guard=True)
        knob(g, f"{id}:temp", -w * 0.4 + 0.055, -h * 0.33, z, f"{title} setpoint".replace("\n", " "), 0.012, value=R.randint(-60, 80))
    g.label("PWR", -w * 0.4, -h * 0.33 + 0.024, z + 0.0004, h=0.0034, color=ink)
    g.label("TEMP", -w * 0.4 + 0.055, -h * 0.33 + 0.024, z + 0.0004, h=0.0034, color=ink)
    for i in range(3):
        g.add(led(0.002, ("led-green", "led-green", "led-amber")[i]), -w * 0.06, h * (0.16 - i * 0.07), z)
        g.label(("RUN", "LINK", "HTR")[i], -w * 0.06 + 0.017, h * (0.16 - i * 0.07), z + 0.0004, h=0.0032, color=ink)
    part_label(g, w * 0.36, h * 0.37, z + 0.0004, (f"P/N {R.randint(100, 999)}-{R.randint(10000, 99999)}",), 0.002)
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(quarter(), sx * (w / 2 - 0.029), sy * (h / 2 - 0.029), z)
    g.add(pull(0.09, 0.03), w * 0.43, 0, z, rz=90)
    return g


def drawer(id, w=IW, h=0.177, seed=0, title="ISIS DRAWER 1", mat="white", depth=0.3):
    """4-panel-unit drawer: slides out on rails, two handles, two latches."""
    R = rng(seed)
    g = Group("drawer")
    d = Group()
    d.add(plate(w, h, 0.005, 0.004, mat, 0.0012), 0, 0, 0)
    for s in (-1, 1):
        d.add(pull(0.09, 0.036, 0.0048), s * (w / 2 - 0.05), 0, 0.005, rz=90)
        d.add(paddle(), s * (w / 2 - 0.13), 0, 0.005)
        d.add(plate(depth, h - 0.03, 0.002, 0, "alu", 0), s * (w / 2 - 0.02), 0, -depth / 2, ry=90 * s, res=0.12)
        d.add(plate(w - 0.04, depth, 0.002, 0, "alu", 0), 0, -h / 2 + 0.016, -depth / 2, rx=-90, res=0.12)
    d.add(plate(w - 0.04, h - 0.03, 0.002, 0, "alu", 0), 0, 0, -depth, res=0.12)
    for i in range(4):
        d.add(box(0.19, h - 0.055, depth - 0.05, ("foam", "plastic-grey", "nomex", "foam")[(i + seed) % 4], 0.006, r=0.01), (i - 1.5) * 0.215, -0.006, -depth + 0.012, res=0.12)
    d.label(title, -w * 0.08, h * 0.24, 0.0054, h=0.0088)
    part_label(d, w * 0.18, h * 0.2, 0.0054, (f"P/N {R.randint(100, 999)}-{R.randint(10000, 99999)}-1", f"S/N {R.randint(100, 999)}"), 0.0024)
    for i in range(R.randint(2, 5)):
        stick(d, R, (-w * 0.28, w * 0.3), (-h * 0.3, -h * 0.05), 0.005)
    for sx in (-1, 1):
        for sy in (-1, 1):
            d.add(quarter(), sx * (w / 2 - 0.014), sy * (h / 2 - 0.014), 0.005)
    if id:
        g.control(id, "drawer", d, axis=(0, 0, 1), range=(0, depth - 0.04), detents=[0, round(depth - 0.06, 3)], motion="slide", shape="wrap", at=(w / 2 - 0.05, 0, 0.041), out=(0, 0, 1), along=(0, 1, 0), radius=0.0048,
                  label=title.replace("\n", " ").title())
    else:
        g.add(d)
    return g


TITLES = ["CELL SCIENCE 04", "VEG PONDS", "BIOCULTURE 3", "PROTEIN XTL", "SPHERES TOOLS", "FLUIDS 2", "MICRO-9", "SAMPLE STOWAGE", "NANO LAB 5", "COMBUSTION KIT", "FIBER DRAW", "CREW MED 2", "PLANT HAB AUX", "CAMERA SPARES"]


def express(id, code, seed=0, n=2):
    """EXPRESS rack: eight locker places, two drawers, the utility panel with its gas and data ports."""
    R = rng(seed * 7 + 3)
    g = frame(code)
    y = H / 2 - 0.028 - 0.131
    names = TITLES[:]
    R.shuffle(names)
    for r in range(4):
        for c in range(2):
            x = (c - 0.5) * 0.484
            k = r * 2 + c
            t = names[k]
            loc = f"LKR {k + 1}"
            if R.random() < 0.42:
                g.add(payload(f"{id}:lkr{k + 1}", seed=seed * 10 + k, title=t, mat=R.choice(("alu-cast", "black", "white", "grey", "blue-anod-dark", "cream")), page=R.choice(("payload", "plot", "temps"))), x, y, 0)
            else:
                g.add(locker(f"{id}:lkr{k + 1}", seed=seed * 10 + k, title=t, mat=R.choice(("white", "cream", "white", "grey")), code=loc), x, y, 0)
        y -= 0.262
    y += 0.131 - 0.0915
    for k in range(2):
        g.add(drawer(f"{id}:drw{k + 1}", h=0.177, seed=seed + k, title=f"DRAWER {k + 1}  ·  {names[9 + k]}"), 0, y)
        y -= 0.181
    h = 0.114
    y += 0.0905 - h / 2 - 0.001
    p = panel(IW, h, "white", 0.004, 0.004, step=0.24, inset=0.012)
    p.label(f"EXPRESS RACK {n}", -0.36, 0.036, 0.0044, h=0.0095)
    for i, t in enumerate(("GN2 OUT", "VES", "VRS", "MTL SUPPLY", "MTL RETURN", "ETHERNET 1", "ETHERNET 2", "RS-422", "VIDEO")):
        x = -0.42 + i * 0.082
        p.add((dust_cap(0.0155, "brass"), dust_cap(), dust_cap(), dust_cap(0.0155, "blue-anod"), dust_cap(0.0155, "red-paint"), socket(), connector(), connector(), socket())[i], x, -0.006, 0.004)
        p.label(t, x, -0.034, 0.0044, h=0.0035)
    toggle(p, f"{id}:master", 0.36, -0.008, 0.004, f"EXPRESS {n} master", guard=True)
    p.label("RACK PWR", 0.36, -0.034, 0.0044, h=0.0035)
    p.add(led(0.0026), 0.4, 0.0, 0.004)
    g.add(p, 0, y)
    g.wire = [(x, y - 0.006, 0.03) for x in (0.072, 0.154)]
    return g


# ---------------------------------------------------------------- stowage
DOORS = {
    "a": [(2, 0.40), (1, 0.27), (2, 0.40), (3, 0.27), (1, 0.21)],
    "b": [(1, 0.40), (3, 0.30), (2, 0.42), (2, 0.43)],
    "d": [(3, 0.36), (2, 0.36), (3, 0.42), (1, 0.41)],
}


def stowage(id, code, seed=0, variant="a", low=()):
    """Resupply stowage rack: hard doors of several sizes, dished paddle latches, contents cards, Velcro everywhere.
    low: the doors (by number) opened by their lower paddle, where something stands in front of the upper one."""
    R = rng(seed * 13 + 1)
    g = frame(code)
    rows = DOORS.get(variant, DOORS["a"])
    tot = sum(h for _, h in rows)
    y = H / 2 - 0.03
    n = 0
    items = ["FOOD · BREAKFAST", "CLOTHING 2", "OFFICE SUPPLIES", "WIPES · DRY", "FILTERS · HEPA", "GLOVES · NITRILE", "TOWELS", "BATTERIES 28 V", "CABLES · DATA", "IFM TOOLS", "HYGIENE KITS", "LAMP SPARES", "MED CONSUMABLES", "TAPE · KAPTON"]
    for cols, h0 in rows:
        h = h0 / tot * (H - 0.06)
        w = IW / cols
        for c in range(cols):
            n += 1
            x = -IW / 2 + (c + 0.5) * w
            pw, ph = round(w - 0.006, 4), round(h - 0.006, 4)
            d = Group()
            mat = R.choice(("white", "white", "cream", "white"))
            d.add(plate(pw, ph, 0.006, 0.007, mat, 0.0018), pw / 2, 0, 0)
            if ph > 0.3 and pw > 0.4:  # a window onto what is inside
                d.add(plate(0.17, 0.12, 0.0035, 0.008, "alu", 0.001, holes=(("r", 0, 0, 0.142, 0.092, 0.006),)), pw * 0.3, ph * 0.18, 0.006)
                d.add(plate(0.142, 0.092, 0.0002, 0, "glass-dark", 0), pw * 0.3, ph * 0.18, 0.0066)
            q = 0.0004 + 0.006
            for s in (-1, 1) if ph > 0.3 else (0,):
                d.add(paddle(), pw - 0.045, s * ph * 0.32, 0.006, rz=90)
            t = items[(n * 5 + seed * 3) % len(items)]
            d.label(t.split(" · ")[0] + ("\n" + t.split(" · ")[1] if " · " in t else ""), pw * (0.3 if pw < 0.4 else 0.68), ph * 0.1, q, h=0.0085)
            d.label(f"{'ABCDEFGH'[n % 8]}{n}", 0.03, ph / 2 - 0.022, q, h=0.011)
            part_label(d, pw * 0.3, -ph * 0.22, q, (f"BARCODE {R.randint(100000, 999999)}J", f"QTY {R.randint(2, 48)}"), 0.0026)
            for i in range(R.randint(1, 4)):
                stick(d, R, (pw * 0.2, pw * 0.8), (-ph * 0.42, ph * 0.38), 0.006, h=0.05 if R.random() < 0.3 else 0.025, turns=(0, 0, 90))
            if R.random() < 0.3:
                d.add(tape(0.09, 0.024, R.choice(("kapton", "tape-grey"))), pw * 0.9, ph / 2 - 0.004, 0.006, rz=90)
            g.control(f"{id}:door{n}", "door", d, x - pw / 2, y - h / 2, -0.004, axis=(0, -1, 0), range=(0, 100), detents=[0, 100], shape="pinch", at=(pw - 0.045, (-0.32 if n in low else 0.32) * ph if ph > 0.3 else 0, 0.012), out=(0, 0, 1), along=(1, 0, 0), radius=0.01,
                      label=t.replace(" · ", " ").capitalize() + " door")
            for s in (-0.3, 0.3):
                g.add(hinge(0.05), x - pw / 2 - 0.001, y - h / 2 + s * ph, 0.002, rz=90)
        # shelf behind the row, and bags on it
        _in = g.inside(f"{id}:door{n}")
        _in.add(plate(IW, 0.24, 0.002, 0, "alu", 0), 0, y - h, -0.125, rx=-90, res=0.12)
        for c in range(3):
            _in.add(box(IW / 3 - 0.03, h - 0.05, 0.14, ("nomex", "nomex-blue", "nomex")[(c + n) % 3], 0.012, r=0.02), (c - 1) * IW / 3, y - h / 2, -0.22, res=0.12)
        y -= h
    return g


def soft(id, code, seed=0, variant="c"):
    """Soft stowage: bags strapped into the rack's frame, a cloth cover pulled half across, a net."""
    R = rng(seed * 17 + 5)
    g = frame(code)
    g.add(plate(IW, H - 0.06, 0.002, 0, "nomex", 0), 0, 0, -0.17, res=0.25)
    tags = [("CTB 0.5  S/N 1033", "CLOTHING · CREW 4"), ("CTB 1.0  S/N 1147", "FOOD · DINNER"), ("CTB 1.0  S/N 1212", "TOWELS · WIPES"), ("CTB 0.5  S/N 0981", "EVA SPARES"), ("CTB 2.0  S/N 0417", "TRASH · RETURN")]
    if variant == "c":
        rows = [(0.42, 2, "nomex"), (0.40, 1, "nomex"), (0.36, 2, "nomex"), (0.32, 1, "nomex-brown")]
    else:
        rows = [(0.52, 1, "nomex-brown"), (0.34, 2, "nomex"), (0.34, 1, "nomex"), (0.30, 2, "nomex-blue")]
    y = H / 2 - 0.04
    k = 0
    for h, cols, mat in rows:
        w = IW / cols
        for c in range(cols):
            t = tags[(k + seed) % len(tags)]
            g.add(bag(round(w - 0.03, 3), round(h - 0.03, 3), 0.17, mat, seed + k, tag=t[0], contents=t[1]), -IW / 2 + (c + 0.5) * w + R.uniform(-0.006, 0.006), y - h / 2, -0.165, rz=R.uniform(-1.6, 1.6))
            k += 1
        y -= h + 0.002
    for i, (yy, sag) in enumerate(((0.36, 0.07), (-0.05, 0.075), (-0.47, 0.07))):
        g.add(bungee((-W / 2 + 0.02, yy, 0.008), (W / 2 - 0.02, yy + R.uniform(-0.05, 0.05), 0.008), sag, mat=("webbing-blue", "webbing-black")[i % 2]))
    return g


# ---------------------------------------------------------------- systems
def avionics(id, code, seed=0, variant="a"):
    """Systems rack: closeout panels with quarter-turns, access doors, air grilles, fire port, connectors along the foot."""
    R = rng(seed * 19 + 7)
    g = frame(code)
    ids = {"a": "AVIONICS 1", "b": "MODERATE TEMP LOOP", "c": "LOW TEMP LOOP · CCAA"}
    if variant == "a":
        cells = [(0, 0.625, 0.968, 0.31, "p"), (-0.245, 0.23, 0.478, 0.46, "d"), (0.245, 0.23, 0.478, 0.46, "p"), (0, -0.215, 0.968, 0.41, "p"), (0, -0.60, 0.968, 0.34, "u")]
    elif variant == "b":
        cells = [(-0.245, 0.55, 0.478, 0.46, "g"), (0.245, 0.55, 0.478, 0.46, "p"), (0, 0.12, 0.968, 0.38, "p"), (-0.325, -0.34, 0.316, 0.52, "p"), (0.162, -0.34, 0.642, 0.52, "w"), (0, -0.695, 0.968, 0.17, "u")]
    else:
        cells = [(0, 0.66, 0.968, 0.24, "g"), (0, 0.31, 0.968, 0.44, "p"), (-0.162, -0.17, 0.642, 0.5, "w"), (0.325, -0.17, 0.316, 0.5, "d"), (0, -0.605, 0.968, 0.35, "u")]
    first = True
    for i, (x, y, w, h, t) in enumerate(cells):
        w, h = round(w, 4), round(h - 0.006, 4)
        mat = R.choice(("white", "white", "cream"))
        if t in "pd":
            p = panel(w, h, mat, 0.004, 0.006, step=0.17)
            if first:
                p.label(ids[variant], 0, h / 2 - 0.045, 0.0044, h=0.012)
                first = False
            p.label(f"{code}_{'ABCDEFG'[i]}{R.randint(1, 4)}", -w / 2 + 0.06, h / 2 - 0.032, 0.0044, style="plate", h=0.0046)
            fire_hole(p, w / 2 - 0.12, -h / 2 + 0.06, 0.004)
            for k in range(R.randint(3, 7)):
                stick(p, R, (-0.36 * w, 0.3 * w), (-0.28 * h, 0.2 * h), 0.004, h=0.025 if R.random() < 0.7 else 0.05, turns=(0, 0, 90, 4))
            if t == "d":
                dd = Group()
                dd.add(plate(0.3, 0.22, 0.004, 0.012, mat, 0.0014), 0.15, 0, 0)
                dd.add(paddle(), 0.262, 0, 0.004, rz=90)
                dd.label("ACCESS\nFILTER 2", 0.12, 0.05, 0.0044, h=0.0075)
                part_label(dd, 0.11, -0.04, 0.0044)
                p.control(f"{id}:access{i}", "door", dd, -0.15, -0.02, 0.0042, axis=(0, -1, 0), range=(0, 100), detents=[0, 100], shape="pinch", at=(0.262, 0, 0.008), out=(0, 0, 1), along=(1, 0, 0), radius=0.01, label="Filter access")
                for s in (-0.07, 0.07):
                    p.add(hinge(0.05), -0.152, -0.02 + s, 0.006, rz=90)
            if R.random() < 0.6:
                sheet(p, R.uniform(-0.3, 0.1) * w, 0.0, 0.0042, 0.12, 0.16, R.uniform(-3, 3), R.choice(("FILTER CLEANING", "LOOP A CONFIG", "CONTACTS · GMT 357", "IFM 2.4.102")), seed + i)
            if t == "p" and w > 0.9 and h > 0.3:
                part_label(p, 0.28, 0.06, 0.0044)
                p.label("CAUTION\nDO NOT BLOCK\nAIR FLOW", 0.12, h / 2 - 0.05, 0.0044, style="caution", h=0.0062, w=0.095, hh=0.045)
            g.add(p, x, y, -0.004)
        elif t == "g":
            p = panel(w, h, mat, 0.004, 0.006, step=0.17, holes=(("r", 0, 0, w - 0.12, h - 0.12, 0.01),))
            p.add(grille(round(w - 0.09, 4), round(h - 0.09, 4), mat, "louvre" if variant == "c" else "mesh"), 0, 0, 0.004)
            p.label("RETURN AIR · DO NOT COVER", 0, h / 2 - 0.028, 0.0044, h=0.0058)
            g.add(p, x, y, -0.004)
        elif t == "w":  # open: the plumbing shows
            pl = Group()
            pl.add(plate(w, h, 0.002, 0, "alu", 0), 0, 0, -0.14)
            for k in range(4):
                yy = -h / 2 + 0.08 + k * (h - 0.14) / 3
                bx = w * R.uniform(0.05, 0.3)
                pl.add(unique(tube([(-w / 2, yy, -0.1), (-w * 0.2, yy, -0.1), (-w * 0.1, yy + 0.03, -0.07), (bx, yy + 0.03, -0.07), (bx + 0.05, yy - 0.02, -0.1), (w / 2, yy - 0.02, -0.1)], 0.0085 + 0.003 * (k % 2), ("steel", "cable-steel", "steel", "alu")[k], 10), "pipe", 0.7))
                pl.add(union(0.0155), bx - 0.06, yy + 0.03, -0.07, ry=90)
                pl.add(cable_clip(0.009, "steel"), -w * 0.35, yy, -0.11)
                pl.label(("LTL SUPPLY →", "← LTL RETURN", "MTL SUPPLY →", "N2 100 PSI")[k], -w * 0.33, yy, -0.0885 + 0.0005, style="plate", h=0.0052)
            pl.add(valve(), w * 0.33, h * 0.2, -0.13)
            pl.add(valve(), w * 0.33, -h * 0.22, -0.13)
            knob(pl, f"{id}:valve{i}", w * 0.33, h * 0.2, -0.072, "Loop valve", 0.024, (0, 90), [0, 90], 0)
            knob(pl, f"{id}:bypass{i}", w * 0.33, -h * 0.22, -0.072, "Bypass valve", 0.024, (0, 90), [0, 90], 90)
            pl.add(small_box(0.15, 0.1, 0.07, "black-anod", "PUMP CTL", seed), -w * 0.02, -h * 0.22, -0.138)
            for s in (-1, 1):
                pl.add(box(0.02, h, 0.14, "alu", 0.001), s * (w / 2 - 0.01), 0, -0.14)
                pl.add(box(w, 0.02, 0.14, "alu", 0.001), 0, s * (h / 2 - 0.01), -0.14)
            pl.add(bundle([(-w / 2 + 0.03, -h / 2, -0.03), (-w * 0.3, -h * 0.2, -0.05), (-w * 0.32, h * 0.2, -0.04), (-w * 0.22, h / 2, -0.03)], 6, 0.012, seed), 0, 0, 0)
            g.add(pl, x, y, 0)
        elif t == "u":
            p = panel(w, h, "white", 0.004, 0.006, step=0.24)
            n = 7
            for r in range(2 if h > 0.25 else 1):
                for k in range(n):
                    xx = -w / 2 + 0.09 + k * (w - 0.3) / (n - 1)
                    yy = (h * 0.16 if h > 0.25 else 0) - r * 0.13
                    c = R.choice((connector, connector, socket, dust_cap))
                    p.add(c(R.choice((0.0115, 0.0135, 0.0165))), xx, yy, 0.004)
                    p.label(f"J{r * n + k + 1:02d}", xx, yy - 0.031, 0.0044, h=0.0042)
                    g.wire = getattr(g, "wire", []) + ([(x + xx, y + yy, 0.026)] if c is connector else [])
            p.label("Z-PANEL  UMBILICAL INTERFACE", -w * 0.18, h / 2 - 0.042, 0.0044, h=0.0055)
            toggle(p, f"{id}:rms", w / 2 - 0.1, 0.0, 0.004, "Rack maintenance switch", guard=True)
            p.label("RACK MAINT SW", w / 2 - 0.1, -0.035, 0.0044, h=0.0042)
            p.add(led(0.0026), w / 2 - 0.06, 0.006, 0.004)
            g.add(p, x, y, -0.004)
    return g


@part
def union(r=0.0155, mat="steel"):
    """Hex pipe union along z."""
    g = prism(circle(r, 6), 0.016, mat, c=0.0015, back=True)
    g.add(prism(circle(r * 0.86, 6, a0=0.3), 0.012, "brass", c=0.0012, back=True), place(0, 0, 0.018))
    return g


@part
def valve(mat="alu-cast"):
    g = lathe([(0.026, 0), (0.026, 0.02), (0.02, 0.026), (0.02, 0.05), (0.012, 0.056), (0, 0.056)], mat, 20)
    return g.add(bar(circle(0.014, 14), 0.09, mat, c=0.002), place(0, 0, 0.022))


def power(id, code, seed=0, rpcs=()):
    """Power distribution: remote power controller modules in rows, a breaker for every load.
    rpcs: loads of the first module, wired to systems.ts: (label, system id)."""
    R = rng(seed + 31)
    g = frame(code)
    g.add(plate(IW, 0.15, 0.004, 0.006, "white", 0.0014), 0, H / 2 - 0.106, -0.004)
    g.label("SECONDARY POWER DISTRIBUTION", -0.2, H / 2 - 0.075, 0.0004, h=0.012)
    g.label("DANGER\nHIGH VOLTAGE\n120 VDC", 0.32, H / 2 - 0.106, 0.0004, style="danger", h=0.0085, w=0.15, hh=0.09)
    g.screen("power", 0.15, 0.06, -0.38, H / 2 - 0.13, 0.0014)
    y = H / 2 - 0.19
    loads = ["CABIN FAN", "IMV FAN", "SMOKE DET", "MDM LA-1", "MDM LA-2", "HTR SHELL", "HTR HATCH", "AVIONICS AIR", "VIDEO SW", "ATU 1", "ATU 2", "PUMP LTL", "PUMP MTL", "RACK 3", "RACK 5", "SPARE"]
    for m in range(6):
        h = 0.2
        name = ("LA1A3A", "LA1A4B", "LA2A1C", "LA2B3D", "LA1B2E", "LA2B1F")[m]
        p = Group()
        mat = ("black", "black", "black", "black", "black", "black")[m]
        p.add(plate(IW, h - 0.008, 0.006, 0.004, "alu-cast", 0.0014), 0, 0, 0)
        p.add(plate(IW - 0.06, h - 0.04, 0.0015, 0.005, "grey", 0.0006), 0, 0, 0.006)
        z = 0.0075
        p.label(f"RPCM  {name}", -IW / 2 + 0.12, h / 2 - 0.038, z + 0.0004, h=0.0085, color="#111")
        part_label(p, IW / 2 - 0.1, h / 2 - 0.04, z + 0.0004, (f"P/N R077416-{m + 1}", f"S/N {R.randint(100, 999)}"), 0.0022)
        # input breaker, bigger, with a guard
        breaker(p, f"{id}:{name}:in", -IW / 2 + 0.085, -0.02, z, f"{name} input", use=f"rpcm:{name}" if m == 0 else None)
        p.add(toggle_guard(), -IW / 2 + 0.085, -0.02, z, s=1.5)
        p.label("INPUT", -IW / 2 + 0.085, -0.058, z + 0.0004, h=0.005, color="#111")
        p.label("|", -IW / 2 + 0.125, -0.02, z + 0.0004, h=0.07, color="#333")
        for k in range(8):
            x = -IW / 2 + 0.18 + k * 0.094
            use = rpcs[k][1] if m == 0 and k < len(rpcs) else None
            t = rpcs[k][0] if m == 0 and k < len(rpcs) else loads[(m * 5 + k * 3) % len(loads)]
            breaker(p, f"{id}:{name}:{k + 1}", x, -0.012, z, t.title(), on=t != "SPARE", use=use)
            p.add(led(0.002, "led-green" if t != "SPARE" else "steel-dark"), x, 0.022, z)
            p.label(t.replace(" ", "\n", 1) if len(t) > 9 else t, x, -0.05, z + 0.0004, h=0.0042, color="#111")
            p.label(str(k + 1), x - 0.02, -0.012, z + 0.0004, h=0.005, color="#111")
        for sx in (-1, 1):
            p.add(pull(0.08, 0.03), sx * (IW / 2 - 0.015), 0, 0.006, rz=90)
            for sy in (-1, 1):
                p.add(quarter(), sx * (IW / 2 - 0.015), sy * (h / 2 - 0.018), 0.006)
        g.add(p, 0, y - h / 2, -0.004)
        y -= h
    h = y + H / 2 - 0.03
    p = panel(IW, round(h, 4), "white", 0.004, 0.006, step=0.24)
    p.label("LOCK OUT / TAG OUT BEFORE DEMATING CONNECTORS", 0, 0.012, 0.0044, h=0.0075)
    fire_hole(p, 0.38, -0.02, 0.004)
    g.add(p, 0, y - h / 2, -0.004)
    return g


def air(id, code, seed=0):
    """Carbon dioxide removal: the lower half open, two beds in white blankets, valves and hoses; the upper half closed."""
    R = rng(seed + 41)
    g = frame(code)
    p = panel(IW, 0.44, "white", 0.004, 0.006, step=0.17, holes=(("r", -0.28, 0.04, 0.26, 0.2, 0.01),))
    p.add(grille(0.29, 0.23, "white", "louvre"), -0.28, 0.04, 0.004)
    p.label("ATMOSPHERE REVITALIZATION", 0.14, 0.17, 0.0044, h=0.0125)
    p.label("CO2 REMOVAL ASSEMBLY", 0.14, 0.145, 0.0044, h=0.0085)
    p.screen("cdra", 0.15, 0.09, 0.06, 0.04, 0.0055)
    p.add(plate(0.17, 0.11, 0.005, 0.005, "black", 0.0014, holes=(("r", 0, 0, 0.152, 0.092, 0.002),)), 0.06, 0.04, 0.004)
    knob(p, f"{id}:bed", 0.22, 0.05, 0.004, "Active bed", 0.019, (-35, 35), [-35, 35], -35, use="cdra:bed")
    p.label("BED 1", 0.19, 0.088, 0.0044, h=0.0052)
    p.label("BED 2", 0.252, 0.088, 0.0044, h=0.0052)
    toggle(p, f"{id}:power", 0.33, 0.05, 0.004, "CDRA power", guard=True, use="cdra:power")
    p.label("CDRA PWR", 0.33, 0.018, 0.0044, h=0.0048)
    for i in range(3):
        p.add(led(0.0026, ("led-green", "led-amber", "led-green")[i]), 0.39, 0.075 - i * 0.022, 0.004)
        p.label(("ADS", "HTR", "FAN")[i], 0.418, 0.075 - i * 0.022, 0.0044, h=0.0042)
    fire_hole(p, -0.05, -0.15, 0.004)
    p.label("CAUTION\nHOT SURFACE\nBEHIND PANEL", 0.3, -0.13, 0.0044, style="caution", h=0.0066, w=0.13, hh=0.052)
    for i in range(5):
        p.add(velcro(), R.uniform(-0.4, 0.1), -0.13 + R.uniform(-0.03, 0.03), 0.004)
    g.add(p, 0, H / 2 - 0.25, -0.004)
    q = Group()
    h = 0.92
    q.add(plate(IW, h, 0.002, 0, "steel-dark", 0), 0, 0, -0.28, res=0.5)
    for s in (-1, 1):
        q.add(bed(), s * 0.24, 0.13, -0.15)
        q.label(f"DESICCANT / ADSORBENT\nBED {1 if s < 0 else 2}", s * 0.24, 0.16, -0.0345, style="plate", h=0.0075)
        for yy in (0.02, 0.27):
            q.add(_web([(s * 0.24 - 0.2, yy, -0.13), (s * 0.24 - 0.18, yy, -0.045), (s * 0.24, yy, -0.032), (s * 0.24 + 0.18, yy, -0.045), (s * 0.24 + 0.2, yy, -0.13)], 0.025, [(-1, 0, 0.3), (-0.5, 0, 1), (0, 0, 1), (0.5, 0, 1), (1, 0, 0.3)], "webbing"))
    q.add(duct([(-0.4, -0.12, -0.12), (-0.38, -0.24, -0.08), (-0.2, -0.3, -0.05), (0.0, -0.24, -0.07), (0.05, -0.12, -0.13)], 0.034, "cable-steel", seg=14, pitch=0.009), 0, 0, 0)
    for k, (x, y) in enumerate(((0.16, -0.26), (0.34, -0.26))):
        q.add(valve(), x, y, -0.17, s=1.4)
        q.add(small_box(0.08, 0.06, 0.05, "black-anod", "ASV " + "10" + str(3 + k), k, 2), x, y, -0.095)
    q.add(unique(tube([(0.16, -0.3, -0.12), (0.16, -0.4, -0.1), (0.05, -0.42, -0.08), (-0.2, -0.4, -0.09), (-0.45, -0.42, -0.12)], 0.013, "steel", 10), "pipe"))
    q.add(unique(tube([(0.34, -0.3, -0.12), (0.36, -0.38, -0.08), (0.2, -0.37, -0.05), (-0.1, -0.43, -0.05), (-0.3, -0.36, -0.07), (-0.46, -0.37, -0.1)], 0.010, "cable-steel", 10), "pipe"))
    q.add(union(0.02), 0.0, -0.418, -0.081, ry=88)
    q.add(bundle([(-0.46, 0.4, -0.04), (-0.44, 0.1, -0.05), (-0.45, -0.2, -0.03), (-0.3, -0.33, -0.03), (0.1, -0.33, -0.03), (0.3, -0.34, -0.06)], 7, 0.013, 5))
    g.add(q, 0, -0.33, 0)
    return g


@part
def bed(mat="nomex"):
    g = prism(rect(0.38, 0.42, 0.06, 7), 0.11, mat, c=0.028)
    for y in (-0.23, 0.23):
        g.add(prism(rect(0.3, 0.05, 0.01, 3), 0.09, "alu-cast", c=0.004), place(0, y, 0))
    return g


@part
def _dewar(mat="white-clean"):
    """A freezer's round door: stepped rim, dished middle."""
    g = lathe([(0.205, 0), (0.205, 0.022), (0.198, 0.03), (0.188, 0.031), (0.183, 0.026), (0.17, 0.026), (0.165, 0.034), (0.15, 0.04), (0.06, 0.044), (0, 0.045)], mat, 72)
    return g.add(lathe([(0.214, 0), (0.214, 0.006), (0.206, 0.0065)], "steel", 72))


def freezer(id, code, seed=0):
    """−80 °C freezer: four round doors with big latch handles, a control head above."""
    R = rng(seed + 51)
    g = frame(code)
    p = panel(IW, 0.33, "white-clean", 0.004, 0.006, step=0.24)
    p.label("MINUS EIGHTY LAB FREEZER 2", -0.17, 0.125, 0.0044, h=0.0125)
    p.add(plate(0.21, 0.13, 0.007, 0.006, "black", 0.0016, holes=(("r", 0, 0, 0.186, 0.106, 0.003),)), -0.34, 0.0, 0.004)
    p.screen("melfi", 0.184, 0.104, -0.34, 0.0, 0.0058)
    for i in range(4):
        x = -0.18 + i * 0.075
        button(p, f"{id}:d{i + 1}", x, 0.02, 0.004, f"Dewar {i + 1} select", 0.03, 0.022, "plastic-white")
        p.label(f"D{i + 1}", x, 0.045, 0.0044, h=0.0055)
        p.add(led(0.0024), x, -0.004, 0.004)
        p.label(("−97.1", "−96.8", "−37.2", "+2.1")[i], x, -0.022, 0.0044, h=0.005)
    knob(p, f"{id}:speed", 0.16, 0.012, 0.004, "Brayton speed", 0.018, value=60)
    p.label("BRAYTON SPEED", 0.16, 0.045, 0.0044, h=0.0045)
    toggle(p, f"{id}:pwr", 0.24, 0.01, 0.004, "Freezer power", guard=True)
    p.label("MAIN", 0.24, 0.045, 0.0044, h=0.0045)
    p.label("CAUTION\nCRYOGENIC SURFACES\nWEAR GLOVES", 0.38, 0.02, 0.0044, style="caution", h=0.0066, w=0.15, hh=0.056)
    p.add(grille(0.5, 0.07, "white-clean"), -0.05, -0.1, 0.004)
    p.add(pull(0.11), 0.4, -0.1, 0.004)
    g.add(p, 0, H / 2 - 0.195, -0.004)
    q = panel(IW, 1.22, "white-clean", 0.004, 0.006, step=0.24)
    for i in range(4):
        x, y = (i % 2 - 0.5) * 0.47, 0.3 - (i // 2) * 0.52
        d = Group()
        d.add(_dewar(), 0.2, 0, 0)
        d.add(_freezer_bar(), 0.2, 0, 0.045)
        d.label(f"DEWAR {i + 1}", 0.2, 0.1, 0.0432, h=0.0145)
        # Clear of the handle, which stands in front of all that lies between y -0.09 and 0.09.
        d.label(("−80 °C", "−80 °C", "−26 °C", "+4 °C")[i], 0.2, 0.122, 0.0424, h=0.0095)
        part_label(d, 0.2, -0.134, 0.0422, (f"S/N 00{i + 1}", "MAX OPEN 60 s"), 0.0032)
        d.handhold((0.2, -0.055, 0.092), (0.2, 0.055, 0.092), 0.011)
        q.add(plate(0.04, 0.12, 0.02, 0.006, "alu-cast", 0.002), x - 0.215, y, 0.004)
        q.add(plate(0.37, 0.37, 0.001, 0.18, "foil", 0), x, y, -0.002)
        q.control(f"{id}:dewar{i + 1}", "door", d, x - 0.2, y, 0.006, axis=(0, -1, 0), range=(0, 95), detents=[0, 95], shape="wrap", at=(0.2, 0, 0.092), out=(0, 0, 1), along=(0, 1, 0), radius=0.011, label=f"Dewar {i + 1}")
    g.add(q, 0, -H / 2 + 0.03 + 0.61, -0.004)
    return g


@part
def _freezer_bar():
    g = bar(rect(0.022, 0.022, 0.009, 4), 0.17, "blue-anod", c=0.003).moved(place(0, 0, 0.047, rz=90))
    for s in (-1, 1):
        g.add(box(0.024, 0.02, 0.046, "alu-bead", 0.002, r=0.004), place(0, s * 0.07, 0))
    return g.add(lathe([(0.03, 0), (0.03, 0.006), (0.024, 0.01), (0, 0.01)], "alu-bead", 24))


@part
def _ring(r0, r1, t, mat, seg=56):
    return lathe([(r1, 0), (r1, t - 0.002), (r1 - 0.002, t), (r0 + 0.002, t), (r0, t - 0.002), (r0, 0)], mat, seg)


def window(id, code, seed=0):
    """Window rack: a round optical window in a black well, a bracket for the camera, blackout cover folded back. Leaves a real hole: the glass
    is the game's (a point of kind 'window')."""
    R = rng(seed + 61)
    g = frame(code, back=-0.32)
    hr = 0.262
    # the front plate, black inside for good pictures
    g.add(plate(IW, 0.86, 0.006, 0.008, "black-anod", 0.0016, holes=(("c", 0, 0, 0.31),)), 0, 0, -0.03)
    g.items = [i for i in g.items if not (hasattr(i[0], "name") and i[0].name == "plate" and i[0].geo.slots == ["steel-dark"] and abs(i[1].translation.z + 0.32) < 1e-6)]
    g.add(plate(W, H, 0.002, 0, "steel-dark", 0, holes=(("c", 0, 0, 0.29),)), 0, 0, -0.32, res=0.12)
    g.add(_well(0.31, 0.29, 0.29), 0, 0, -0.32)
    g.add(_ring(hr, 0.306, 0.02, "alu-bead"), 0, 0, -0.2)
    g.add(_ring(hr - 0.004, hr + 0.01, 0.026, "seal"), 0, 0, -0.2)
    for i in range(24):
        a = i / 24 * 2 * math.pi
        g.add(screw(0.0042), math.cos(a) * 0.288, math.sin(a) * 0.288, -0.18)
    g.add(_ring(0.306, 0.345, 0.012, "black-anod"), 0, 0, -0.025)
    for i in range(12):
        a = (i + 0.5) / 12 * 2 * math.pi
        g.add(screw(0.0035), math.cos(a) * 0.326, math.sin(a) * 0.326, -0.013)
    g.label("NADIR WINDOW · DO NOT TOUCH GLASS", 0, 0.37, -0.0235, h=0.0085, color="#e8e8e4")
    g.label("CLEAN WITH DRY WIPES ONLY · IFM 2.1.17", 0, 0.352, -0.0235, h=0.0045, color="#e8e8e4")
    for s, t in ((1, "WINDOW OBSERVATIONAL RESEARCH FACILITY"), (-1, "")):
        p = panel(IW, 0.345, "white", 0.004, 0.006, step=0.17)
        if t:
            p.label(t, 0, 0.13, 0.0044, h=0.0115)
            p.screen("worf", 0.15, 0.09, -0.32, 0.01, 0.0058)
            p.add(plate(0.17, 0.11, 0.006, 0.005, "black", 0.0014, holes=(("r", 0, 0, 0.152, 0.092, 0.002),)), -0.32, 0.01, 0.004)
            for i in range(5):
                p.add((connector, socket, connector, dust_cap, socket)[i](0.0125), -0.16 + i * 0.06, 0.02, 0.004)
                p.label(("PWR 1", "PWR 2", "VIDEO", "GPS", "ETH")[i], -0.16 + i * 0.06, -0.012, 0.0044, h=0.004)
            toggle(p, f"{id}:htr", 0.2, 0.02, 0.004, "Window heater", guard=True)
            p.label("WINDOW HTR", 0.2, -0.014, 0.0044, h=0.004)
            knob(p, f"{id}:lamp", 0.28, 0.02, 0.004, "Shroud lamp", 0.014, value=-90)
            p.label("SHROUD LT", 0.28, -0.014, 0.0044, h=0.004)
            fire_hole(p, 0.36, -0.1, 0.004)
        else:
            for i in range(6):
                stick(p, R, (-0.4, 0.4), (-0.1, 0.1), 0.004)
            sheet(p, -0.25, 0.0, 0.0044, 0.13, 0.18, -2, "TARGETS · TODAY", 3)
            p.label("STOW SHUTTER HANDLE HERE", 0.2, 0.09, 0.0044, h=0.006)
            p.add(pull(0.12), 0.2, 0.03, 0.004)
        g.add(p, 0, s * (H / 2 - 0.205), -0.004)
    # camera bracket: a post on a slide
    g.add(box(0.05, 0.62, 0.02, "alu-bead", 0.002), -0.41, 0, -0.022)
    g.add(track(0.6), -0.41, 0, -0.002)
    g.add(box(0.06, 0.05, 0.05, "blue-anod", 0.004, r=0.006), -0.41, 0.12, 0.0)
    knob(g, f"{id}:bracket", -0.41, 0.12, 0.05, "Bracket lock", 0.017, (0, 90), [0, 90], 0)
    return g


@part
def _well(r0, r1, d):
    """The black tube between the rack's face and the glass."""
    return lathe([(r0, d), (r1, 0)], "black-anod", 56)


def glovebox(id, code, seed=0):
    """Sealed glovebox pulled out of its rack: sloped front window, two glove ports with cuffs, side port, lamps inside."""
    R = rng(seed + 71)
    g = frame(code)
    d0 = 0.13
    y0 = 0.2
    # body stands out of the rack
    body = Group()
    body.add(_mgs_body(), 0, 0, 0)
    body.add(plate(0.78, 0.33, 0.001, 0, "steel", 0), 0, 0.06, -0.2)
    for s in (-1, 1):
        body.add(plate(0.3, 0.34, 0.001, 0, "white-clean", 0), s * 0.392, 0.06, -0.06, ry=-90 * s)
        body.add(plate(0.78, 0.3, 0.001, 0, "steel" if s < 0 else "white-clean", 0), 0, 0.06 + s * 0.168, -0.06, rx=90 * s)
    body.add(plate(0.5, 0.07, 0.003, 0.004, "lens", 0.0005), 0, 0.226, -0.06, rx=90)
    body.lamp(0.46, 0.06, M=place(0, 0.218, -0.06, rx=90), power=5, color=(1, 0.98, 0.95))
    body.add(small_box(0.13, 0.08, 0.07, "alu", "FURNACE A", 4, 2), -0.2, -0.05, -0.17)
    body.add(small_box(0.1, 0.1, 0.06, "blue-anod-dark", "CAM 1", 5, 2), 0.18, 0.02, -0.18)
    for s in (-1, 1):
        body.add(_ring(0.077, 0.1, 0.024, "alu-bead", 36), s * 0.2, -0.27, d0)
        body.add(_ring(0.072, 0.079, 0.03, "seal", 36), s * 0.2, -0.27, d0)
        body.add(_glove(), s * 0.2, -0.27, d0 + 0.006)
        for i in range(8):
            a = i / 8 * 2 * math.pi
            body.add(screw(0.0032), s * 0.2 + math.cos(a) * 0.0885, -0.27 + math.sin(a) * 0.0885, d0 + 0.024)
        body.handhold((s * 0.455, -0.1, d0 + 0.05), (s * 0.455, 0.12, d0 + 0.05), 0.011)
        body.add(_tall_handle(), s * 0.455, 0.01, d0 + 0.002)
    body.label("MICROGRAVITY SCIENCE GLOVEBOX", 0, 0.284, d0 + 0.0008, h=0.0135)
    body.label("WORK VOLUME  −1.3 mbar", 0, -0.155, d0 + 0.0008, h=0.0065)
    body.label("CAUTION\nCHECK GLOVES\nBEFORE USE", 0, -0.27, d0 + 0.0008, style="caution", h=0.0075, w=0.13, hh=0.06)
    for sx in (-1, 1):
        for i in range(6):
            body.add(quarter(), sx * 0.415, -0.12 + i * 0.075, d0)
    for i in range(9):
        for s in (-1, 1):
            body.add(quarter(), -0.36 + i * 0.09, 0.06 + s * 0.19, d0)
    g.add(body, 0, y0, 0)
    p = panel(IW, 0.18, "white-clean", 0.004, 0.006, step=0.24)
    p.screen("msg", 0.12, 0.08, -0.38, 0, 0.0058)
    p.add(plate(0.14, 0.1, 0.006, 0.005, "black", 0.0014, holes=(("r", 0, 0, 0.122, 0.082, 0.002),)), -0.38, 0, 0.004)
    for i, t in enumerate(("LIGHTS", "FAN", "AIR", "VACUUM", "28 V A", "28 V B")):
        toggle(p, f"{id}:{t.lower().replace(' ', '')}", -0.26 + i * 0.07, 0.005, 0.004, f"Glovebox {t.lower()}", on=i != 3)
        p.label(t, -0.26 + i * 0.07, -0.028, 0.0044, h=0.0045)
        p.add(led(0.0022, "led-green" if i != 3 else "steel-dark"), -0.26 + i * 0.07, 0.036, 0.004)
    knob(p, f"{id}:flow", 0.2, 0.005, 0.004, "Glovebox flow", 0.018, value=30)
    p.label("AIR FLOW", 0.2, -0.03, 0.0044, h=0.0045)
    for i in range(3):
        p.add(connector(0.0135), 0.28 + i * 0.06, 0.005, 0.004)
        p.label(f"J{i + 1}", 0.28 + i * 0.06, -0.03, 0.0044, h=0.0042)
    g.wire = [(0.28 + i * 0.06, -0.325 + 0.005, 0.03) for i in range(3)]
    g.add(p, 0, -0.325, -0.004)
    g.add(drawer(f"{id}:drawer", h=0.18, seed=seed, title="SAMPLE CASSETTES"), 0, -0.51, 0)
    q = panel(IW, 0.17, "white", 0.004, 0.006, step=0.24)
    fire_hole(q, 0.36, 0, 0.004)
    part_label(q, -0.3, 0, 0.0044)
    g.add(q, 0, -0.69, -0.004)
    q = panel(IW, 0.24, "white-clean", 0.004, 0.006, step=0.24)
    q.add(grille(0.6, 0.1, "white-clean"), 0, 0.02, 0.004)
    g.add(q, 0, H / 2 - 0.15, -0.004)
    return g


@part(res=1.3)
def _mgs_body():
    """Box with bevelled edges and a big rounded window opening."""
    return prism(rect(0.94, 0.72, 0.02, 4, 0, -0.04), 0.33, "white-clean", c=0.006, z=-0.2, holes=[rect(0.7, 0.29, 0.035, 5, 0, 0.06)], hole_depth=0.02)


@part
def _tall_handle():
    g = tube([(0, -0.13, 0), (0, -0.13, 0.03), (0, -0.115, 0.048), (0, 0.115, 0.048), (0, 0.13, 0.03), (0, 0.13, 0)], 0.011, "blue-anod", 12, smooth=False, cap=False)
    for y in (-0.13, 0.13):
        g.add(lathe([(0.019, 0), (0.019, 0.004), (0.013, 0.006)], "alu-bead", 18), place(0, y, 0))
    return g


@part(res=1.2)
def _glove():
    """A glove hanging inside out in its port: a wrinkled cone of rubber."""
    from .geo import noise3, smooth_normals
    n, m = 28, 12
    a = np.linspace(0, 2 * math.pi, n + 1)
    t = np.linspace(0, 1, m)
    A, T = np.meshgrid(a, t, indexing="ij")
    p = np.stack([np.cos(A) * 3 + 10, np.sin(A) * 3, T * 7], 2).reshape(-1, 3)
    w = noise3(p, 3).reshape(A.shape)
    R0 = 0.072 * (1 - 0.65 * T ** 0.8) * (1 + 0.16 * w * np.sin(math.pi * np.minimum(1, T * 1.4)))
    R0[-1] = R0[0]
    V = np.stack([np.cos(A) * R0, np.sin(A) * R0, 0.014 - 0.10 * T + 0.012 * w * T], 2)
    dA, dT = np.gradient(V, axis=0), np.gradient(V, axis=1)
    N = np.cross(dA, dT)
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    N[-1] = N[0]
    if N[:, 2, 2].mean() < 0:
        N = -N
    g = Geo()
    g.grid(V, N, np.stack([A * 0.06, T * 0.12], 2), "rubber", flip=True)
    g.add(prism(circle(0.027, 14), 0.001, "rubber", c=0, side=False), place(0, 0, -0.085))
    return g


def quarters(id, code, seed=0):
    """Crew quarters: folding doors, one ajar on the blue quilt inside, name plate, air diffuser, reading light."""
    R = rng(seed + 81)
    g = frame(code)
    w, h = 0.6, 1.36
    g.add(plate(IW, H - 0.06, 0.02, 0.01, "white", 0.003, holes=(("r", 0, -0.04, w, h, 0.03),)), 0, 0, -0.016)
    g.add(cover(IW - 0.04, H - 0.14, "nomex-blue", seed, 0.05, 0.4, "webbing-blue"), 0, 0, -0.3)
    for s, op in ((-1, 0), (1, 38)):
        d = Group()
        dw = w / 2 - 0.004
        d.add(plate(dw, h - 0.012, 0.012, 0.012, "white", 0.003), -s * dw / 2, 0, 0)
        d.add(plate(dw - 0.06, h * 0.4, 0.004, 0.012, "nomex", 0.001), -s * dw / 2, h * 0.22, 0.012)
        d.add(pull(0.13), -s * (dw - 0.04), -0.1, 0.012, rz=90)
        d.add(velcro(), -s * dw / 2, -h * 0.2, 0.012)
        g.control(f"{id}:door{'L' if s < 0 else 'R'}", "door", d, s * w / 2, -0.04, -0.006, axis=(0, s, 0), range=(0, 120), detents=[0, 120], value=op, shape="wrap", at=(-s * (dw - 0.04), -0.1, 0.046), out=(0, 0, 1), along=(0, 1, 0), radius=0.0045, label="Crew quarters door")
    g.label("CREW QUARTERS", 0, H / 2 - 0.07, 0.0044, h=0.016)
    g.label(R.choice(("M. OKAFOR", "J. LINDQVIST", "A. REYES", "S. HADDAD")), -0.38, 0.45, 0.0044, style="plate", h=0.01)
    g.add(grille(0.12, 0.3, "white"), 0.4, 0.3, 0.004)
    toggle(g, f"{id}:fan", 0.4, 0.06, 0.004, "Cabin fan")
    knob(g, f"{id}:light", 0.4, -0.02, 0.004, "Reading light")
    return g


def rack(kind, id, code, seed=0, variant=None, **k):
    f = {"express": express, "stowage": stowage, "soft": soft, "avionics": avionics, "power": power, "air": air, "freezer": freezer, "window": window, "glovebox": glovebox, "quarters": quarters}[kind]
    if variant:
        k["variant"] = variant
    return f(id, code, seed, **k)
