"""Equipment that stands about in the modules: laptops on arms, tablets, cameras' brackets, extinguishers, masks, panels."""
import math
import numpy as np
from mathutils import Matrix, Vector
from .geo import Geo, bar, box, circle, euler, lathe, place, prism, rect, rects, tube
from .parts import (button, cable, connector, dust_cap, grille, knob, latch, led, panel, part_label, plate, pull, screw, socket, toggle, velcro)
from .scene import Group, part, rng, unique


# ---------------------------------------------------------------- laptops
@part
def _lt_base(mat="plastic-black"):
    g = prism(rects(0.335, 0.235, (0.012, 0.004, 0.004, 0.012), 4), 0.022, mat, c=0.0022, back=True)
    # palm rest, touch pad, its buttons, the red stick
    g.add(prism(rect(0.105, 0.056, 0.003, 2, -0.01, -0.076), 0.0004, "plastic-grey", c=0.0002), place(0, 0, 0.022))
    for i in range(3):
        g.add(prism(rect(0.032, 0.011, 0.002, 2, -0.045 + i * 0.035, -0.039), 0.0014, "plastic-black", c=0.0006), place(0, 0, 0.022))
    g.add(prism(rect(0.305, 0.112, 0.003, 2, 0, 0.034), 0.0002, "void", c=0, side=False), place(0, 0, 0.0221))
    return g


@part
def _key(w=0.0165, h=0.0165):
    return prism(rect(w, h, 0.0022, 2), 0.0042, "plastic-black", c=0.0014)


@part
def _lt_lid(mat="plastic-black"):
    g = prism(rect(0.335, 0.225, 0.007, 4), 0.011, mat, c=0.002, back=True, holes=[rect(0.306, 0.193, 0.001, 1, 0, 0.006)], hole_depth=0.003)
    g.add(prism(rect(0.306, 0.193, 0, 1, 0, 0.006), 0.0002, "glass-dark", c=0, side=False), place(0, 0, 0.008))
    return g


ROWS = ["` 1 2 3 4 5 6 7 8 9 0 - = ←", "⇥ Q W E R T Y U I O P [ ] \\", "⇪ A S D F G H J K L ; ' ⏎", "⇧ Z X C V B N M , . / ⇧"]


def laptop(id, page, name="PCS 4", label="PCS laptop", open_=112, on=True):
    """A crew laptop: real keys, a lid on its hinge, a live screen. Base on z = 0, keyboard up (+z), hinge at the far side (+y)."""
    g = Group("laptop")
    g.add(_lt_base())
    y = 0.080
    for i in range(14):  # function row
        g.add(_key(0.0165, 0.009), -0.1432 + i * 0.02205, 0.084, 0.0222)
    for r, row in enumerate(ROWS):
        k = row.split()
        y = 0.0675 - r * 0.0188
        x0 = -0.1432 + (0, 0.004, 0.008, 0.014)[r]
        step = 0.0221 if r == 0 else 0.0214 if r < 3 else 0.0222
        for i, c in enumerate(k):
            x = x0 + i * step
            g.add(_key(0.0185, 0.0165), x, y, 0.0222)
            g.label(c, x - 0.0035, y + 0.003, 0.0266, h=0.0032 if len(c) == 1 and c.isalnum() else 0.0028, color="#c9cdd2")
    y = 0.0675 - 4 * 0.0188
    x = -0.150
    for w in (0.02, 0.02, 0.02, 0.10, 0.02, 0.02, 0.02, 0.02, 0.02):
        g.add(_key(round(w - 0.0028, 4), 0.0165), x + w / 2, y, 0.0222)
        x += w + 0.0034
    g.add(_nub(), -0.004, 0.0205, 0.0222)
    lid = Group()
    lid.add(_lt_lid(), 0, 0.1165, -0.0075)
    if on:
        lid.screen(page, 0.304, 0.191, 0, 0.1225, 0.0009)
    lid.add(_lid_back(), 0, 0.1165, -0.0076)
    lid.label(name, -0.09, 0.012, 0.0036, h=0.0045, color="#d8dde2")
    lid.label("STATION SUPPORT COMPUTER · 80 W", 0.05, 0.012, 0.0036, h=0.0024, color="#8a9096")
    # value 0 = as it stands (open); closing turns it over onto the keys
    M = place(0, 0.114, 0.0225, rx=180 - open_)
    g.control(id + ":lid", "door", lid, M=M, axis=(1, 0, 0), range=(-20, open_ - 4), detents=[0, open_ - 4], value=0,
              shape="pinch", at=(0, 0.222, 0), out=(0, 1, 0), along=(0, 0, 1), radius=0.006, label=f"{label} lid")
    g.control(id + ":pad", "trackpad", _pad_mark(), -0.01, -0.076, 0.0225, axis=(0, 0, -1), range=(0, 0.0008), motion="slide", spring=0, value=0,
              shape="press", at=(0, 0, 0), out=(0, 0, 1), size=(0.105, 0.056), label=label, use=id)
    for i in range(4):
        g.add(led(0.0011, "led-green" if i else "led-amber"), 0.11 + i * 0.01, 0.1005, 0.0218)
    g.add(connector(0.006, 0.016, "plastic-black"), -0.168, 0.06, 0.011, ry=-90)
    g.add(connector(0.006, 0.016, "plastic-black"), 0.168, 0.085, 0.011, ry=90)
    return g


@part
def _nub():
    return lathe([(0.0035, 0), (0.0032, 0.0035), (0.0018, 0.0045), (0, 0.0046)], "red-paint", 10)


@part
def _pad_mark():
    return prism(rect(0.103, 0.054, 0.003, 2), 0.0002, "black-anod", c=0.0001)


@part
def _lid_back(mat="plastic-black"):
    g = Geo()
    g.add(prism(rect(0.335, 0.225, 0.007, 4), 0.0006, mat, c=0.0003, back=False), euler(180) @ place(0, 0, 0))
    for sx in (-0.11, 0.11):
        g.add(bar(circle(0.0055, 10), 0.03, mat, c=0.0006), place(sx, -0.1165, 0.0076))
    return g


# ---------------------------------------------------------------- arms
@part
def _ball(r=0.016, mat="black-anod"):
    n = 9
    return lathe([(r * math.sin(a), -r * math.cos(a)) for a in np.linspace(0.05, math.pi - 0.05, n)], mat, 14)


@part
def _arm_tube(L, r=0.011):
    g = lathe([(r * 0.8, -L / 2), (r * 1.25, -L / 2 + 0.004), (r * 1.25, -L / 2 + 0.028), (r, -L / 2 + 0.032), (r, L / 2 - 0.032), (r * 1.25, L / 2 - 0.028), (r * 1.25, L / 2 - 0.004), (r * 0.8, L / 2)], "black-anod", 16)
    return g.add(lathe([(r * 1.32, -0.008), (r * 1.32, 0.008)], "alu", 16))


@part
def _wing(mat="plastic-white"):
    """Tightening knob of an arm's elbow."""
    a = np.arange(24) / 24 * 2 * math.pi
    q = 0.017 * (1 + 0.09 * np.cos(a * 6))
    return prism(np.stack([np.cos(a) * q, np.sin(a) * q], 1), 0.016, mat, c=0.003, back=True)


def arm(points, foot=True):
    """A jointed bracket arm (ball, tube, elbow, tube, ball) through points, seat-track foot at the first."""
    g = Group("arm")
    P = [Vector(p) for p in points]
    if foot:
        g.add(plate(0.045, 0.06, 0.008, 0.006, "alu-bead", 0.0015))
        g.add(_wing(), 0, -0.018, 0.008)
    for i, (a, b) in enumerate(zip(P[:-1], P[1:])):
        d = b - a
        M = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        M.translation = (a + b) / 2
        g.add(_arm_tube(round(d.length - 0.02, 3)), M=M)
    for i, p in enumerate(P):
        g.add(_ball(), p.x, p.y, p.z)
        if 0 < i < len(P) - 1:
            n = (P[i] - P[i - 1]).cross(P[i + 1] - P[i])
            n = n.normalized() if n.length > 1e-6 else Vector((1, 0, 0))
            M = n.to_track_quat("Z", "Y").to_matrix().to_4x4()
            M.translation = p + n * 0.012
            g.add(_wing(), M=M)
    return g


@part
def _tray(w, h):
    return prism(rect(w, h, 0.012, 4), 0.01, "alu-bead", c=0.002, back=True)


@part
def _socket(H=0.03):
    """What holds a tray on an arm's ball: a cup closed past the ball's middle, a clamping ring, a neck and a flange. The ball is at 0."""
    g = lathe([(0.0164, -0.005), (0.0205, -0.005), (0.0205, 0.011), (0.013, 0.0165), (0.013, H - 0.004), (0.027, H - 0.004), (0.027, H)], "black-anod", 24)
    return g.add(lathe([(0.0207, -0.002), (0.0222, -0.001), (0.0222, 0.006), (0.0207, 0.007)], "alu", 24))


BALL = Vector((0, 0, -0.03))  # where a tray's ball is: the arm's last point


def tray(w=0.34, h=0.24):
    """The tray under a laptop (its top at z = 0.01), with the clamp that takes the ball of an arm at BALL."""
    g = Group("tray")
    g.add(_tray(w, h))
    g.add(_socket(-BALL.z), *BALL)
    g.add(_wing(), 0.021, 0, BALL.z + 0.002, ry=90)
    for i in range(4):
        a = math.radians(45 + 90 * i)
        g.add(screw(0.0025), 0.0205 * math.cos(a), 0.0205 * math.sin(a), -0.004, rx=180)
    return g


def tablet(page="proc", case="blue-paint", name="TABLET 17"):
    g = Group("tablet")
    g.add(_tablet(case))
    g.screen(page, 0.2, 0.142, 0, 0, 0.0096)
    g.label(name, 0, -0.079, 0.0094, h=0.0028, color="#d8dde2")
    return g


@part
def _tablet(case):
    g = prism(rect(0.246, 0.176, 0.014, 5), 0.011, case, c=0.003, back=True, holes=[rect(0.222, 0.155, 0.006, 3)], hole_depth=0.002)
    return g.add(prism(rect(0.222, 0.155, 0.006, 3), 0.0003, "glass-dark", c=0, side=False), place(0, 0, 0.0088))


# ---------------------------------------------------------------- safety
def fire_locker(w=0.2, h=0.46, id="", door=True):
    """Where the portable fire extinguisher lives: a flush door, its red-and-white placard, a paddle latch."""
    return _locker(w, h, id, "PORTABLE\nFIRE\nEXTINGUISHER", "PFE", door)


def mask_locker(w=0.2, h=0.46, id="", door=True):
    return _locker(w, h, id, "PORTABLE\nBREATHING\nAPPARATUS", "PBA", door)


def _locker(w, h, id, text, short, door):
    from .parts import hinge, paddle
    g = Group("locker")
    g.add(plate(w, h, 0.004, 0.008, "white", 0.0012, holes=(("r", 0, 0, round(w - 0.04, 4), round(h - 0.04, 4), 0.006),)))
    d = Group()
    iw, ih = round(w - 0.044, 4), round(h - 0.044, 4)
    d.add(plate(iw, ih, 0.005, 0.005, "white", 0.0015), iw / 2, 0, -0.002)
    d.add(paddle(), iw - 0.036, 0, 0.0031)
    d.label(text, iw / 2 - 0.004, ih * 0.27, 0.0035, style="fire", h=0.0108, w=min(iw - 0.02, 0.13), hh=0.085)
    d.label(short, iw / 2, -ih * 0.36, 0.0035, h=0.012)
    for y in (-ih * 0.36, ih * 0.36):
        g.add(hinge(0.05), -iw / 2 - 0.004, y, 0.004, rz=90)
    if door and id:
        g.control(id, "door", d, -iw / 2, 0, 0.001, axis=(0, -1, 0), range=(0, 105), detents=[0, 105], shape="pinch", at=(iw - 0.036, 0.005, 0.008), out=(0, 0, 1),
                  along=(0, 1, 0), radius=0.008, label=short + " locker")
    else:
        g.add(d, -iw / 2, 0, 0.001)
    # inside
    t = _bottle() if short == "PFE" else _mask()
    g.add(plate(iw, ih, 0.001, 0.001, "grey-dark", 0), 0, 0, -0.16, res=0.2)
    for s in (-1, 1):
        g.add(plate(0.158, ih, 0.001, 0, "white", 0), s * (iw / 2 + 0.001), 0, -0.08, ry=-90 * s, res=0.2)
        g.add(plate(iw, 0.158, 0.001, 0, "white", 0), 0, s * (ih / 2 + 0.001), -0.08, rx=90 * s, res=0.2)
    g.add(t, 0, 0, -0.085)
    return g


@part
def _bottle():
    g = lathe([(0, -0.17), (0.035, -0.165), (0.048, -0.145), (0.05, -0.13), (0.05, 0.05), (0.046, 0.075), (0.03, 0.095), (0.018, 0.1), (0.018, 0.13), (0, 0.13)], "red-paint", 22).moved(euler(-90))
    g.add(tube([(0, 0.12, 0), (0, 0.14, 0.03), (0.0, 0.1, 0.055), (0, 0.02, 0.058)], 0.008, "rubber", 10))
    return g.add(box(0.05, 0.018, 0.03, "black", 0.002, True), place(0, 0.135, -0.01))


@part
def _mask():
    g = lathe([(0, -0.15), (0.03, -0.145), (0.04, -0.13), (0.04, 0.0), (0.02, 0.03), (0, 0.032)], "green", 20).moved(euler(-90) @ place(0, 0, 0))
    return g.add(lathe([(0.062, 0), (0.066, 0.012), (0.055, 0.04), (0.03, 0.055), (0, 0.058)], "rubber", 20), place(0, 0.1, -0.01))


# ---------------------------------------------------------------- panels with a job
def warning_panel(prefix):
    """Caution and warning: five lit buttons under guards."""
    g = Group("cw")
    g.add(plate(0.26, 0.11, 0.006, 0.01, "white-clean", 0.0015))
    g.add(plate(0.244, 0.094, 0.0004, 0.006, "black", 0), 0, 0, 0.006)
    g.add(plate(0.241, 0.091, 0.0004, 0.005, "white-clean", 0), 0, 0, 0.0063)
    g.label("CAUTION AND WARNING", 0, 0.033, 0.0069, h=0.0055)
    for i, (t, m) in enumerate((("TEST", "plastic-grey"), ("FIRE", "plastic-red"), ("ΔP", "plastic-red"), ("ATM", "plastic-red"), ("WARN", "plastic-red"), ("CAUT", "orange"))):
        x = -0.095 + i * 0.038
        button(g, f"{prefix}:cw-{t.lower().replace('Δ', 'd')}", x, -0.006, 0.0066, t, 0.026, 0.026, m)
        g.label(t, x, -0.031, 0.0069, h=0.0042)
        g.add(led(0.0016, "led-green" if i == 0 else "steel-dark"), x, 0.018, 0.0066)
    return g


def audio_unit(prefix):
    """Audio terminal unit: speaker, key pad, display, hand-set."""
    g = Group("atu")
    g.add(box(0.2, 0.26, 0.05, "black", 0.003, r=0.006))
    g.add(plate(0.075, 0.09, 0.002, 0.004, "mesh-black", 0.0004), -0.05, 0.07, 0.05)
    g.add(plate(0.07, 0.03, 0.001, 0.002, "glass-dark", 0.0003), 0.045, 0.095, 0.05)
    g.screen("atu", 0.066, 0.026, 0.045, 0.095, 0.0514)
    for r in range(4):
        for c in range(3):
            t = "123456789*0#"[r * 3 + c]
            x, y = 0.02 + c * 0.024, 0.05 - r * 0.023
            if prefix:
                button(g, f"{prefix}:atu-{'star' if t == '*' else 'hash' if t == '#' else t}", x, y, 0.05, f"Key {t}", 0.018, 0.018, "plastic-white")
            g.label(t, x, y - 0.0125, 0.0506, h=0.003, color="#e8e8e4")
    knob(g, f"{prefix}:atu-vol", -0.055, -0.01, 0.05, "Volume", 0.012, (-135, 135), None, 20)
    g.label("VOL", -0.055, -0.031, 0.0506, h=0.0036, color="#e8e8e4")
    for i, t in enumerate(("PTT", "CALL", "S/G 1", "S/G 2")):
        g.add(led(0.0018, "led-green" if i == 2 else "steel-dark"), -0.078 + i * 0.018, -0.055, 0.05)
        g.label(t, -0.078 + i * 0.018, -0.064, 0.0506, h=0.0022, color="#e8e8e4")
    for i in range(3):
        g.add(connector(0.0085, 0.02), -0.06 + i * 0.055, -0.1, 0.05)
    g.label("AUDIO TERMINAL UNIT", 0, 0.122, 0.0506, h=0.0036, color="#e8e8e4")
    return g


def outlet_panel(n=3, seed=0, prefix=None, w=0.3, h=0.09):
    """Utility outlet panel: power and data sockets, each with its number, some capped, a switch with a guard."""
    R = rng(seed)
    g = panel(w, h, "white", 0.004, 0.005, screw, 0.14, 0.008)
    g.label(f"UOP {seed % 6 + 1}", -w / 2 + 0.035, h / 2 - 0.014, 0.0044, h=0.0048)
    g.label("120 VDC  12 A MAX", w / 2 - 0.055, h / 2 - 0.013, 0.0044, h=0.003)
    for i in range(n):
        x = -w / 2 + 0.05 + i * (w - 0.13) / max(1, n - 1)
        t = R.choice((socket, dust_cap, connector))
        g.add(t(), x, -0.008, 0.004)
        g.label(f"J{i + 1}", x, -0.034, 0.0044, h=0.0034)
        g.points_free = getattr(g, "points_free", []) + [(x, -0.008)]
    if prefix:
        toggle(g, f"{prefix}:uop{seed}", w / 2 - 0.03, -0.006, 0.004, f"Outlet {seed % 6 + 1}", guard=True)
    g.add(led(), w / 2 - 0.03, 0.02, 0.004)
    return g


def smoke_detector():
    g = Group("smoke")
    g.add(box(0.13, 0.09, 0.045, "white", 0.003, r=0.008))
    g.add(plate(0.09, 0.03, 0.0015, 0.003, "mesh", 0.0004), 0, 0.012, 0.045)
    g.add(led(0.002, "led-green"), 0.045, -0.025, 0.045)
    g.label("SMOKE DET 2", -0.012, -0.025, 0.0454, h=0.0044)
    return g


def small_box(w=0.16, h=0.11, d=0.06, mat="blue-paint", title="VIDEO SPLITTER", seed=0, conns=3):
    """One of the many boxes with a fan, a few connectors, lights and stickers."""
    R = rng(seed)
    g = Group("box")
    g.add(box(w, h, d, mat, 0.0025, r=0.004))
    light = mat in ("white", "alu", "cream", "alu-cast", "plastic-white", "white-clean")
    ink = "#15171a" if light else "#e8e8e4"
    g.label(title, 0, h / 2 - 0.013, d + 0.0004, h=0.0042, color=ink)
    for i in range(conns):
        x = -w / 2 + 0.025 + i * (w - 0.05) / max(1, conns - 1)
        g.add(R.choice((connector, socket, dust_cap))(0.0095), x, -h / 2 + 0.024, d)
        g.label(f"J{i + 1}", x, -h / 2 + 0.042, d + 0.0004, h=0.0028, color=ink)
    for i in range(3):
        g.add(led(0.0018, R.choice(("led-green", "led-green", "led-amber"))), w / 2 - 0.018 - i * 0.012, h / 2 - 0.03, d)
    part_label(g, -w * 0.18, h * 0.08, d + 0.0004, (f"P/N {R.randint(100, 999)}-{R.randint(10000, 99999)}-{R.randint(1, 9)}", f"S/N {R.randint(1000, 9999)}"), 0.002)
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(screw(0.0024), sx * (w / 2 - 0.007), sy * (h / 2 - 0.007), d)
    return g
