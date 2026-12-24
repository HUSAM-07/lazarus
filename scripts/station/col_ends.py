"""Columbus' own places beside its racks: the cone at the far end with its feed-through to the platform outside, and the muscle machine."""
import math
import numpy as np
from mathutils import Matrix, Vector
from col_parts import *
from col_parts import _cloth, _hem
from kit import gear, living as lv, soft
from kit.geo import Geo, box, circle, euler, lathe, place, prism, rect, strap, tube
from kit.parts import *
from kit.scene import Group, part, rng, unique

A0, A1, DEEP = 0.76, 0.52, 0.46     # half widths of the alcove: at the wall, at its back; its depth


@part(res=0.9)
def _slope(seed):
    """One cloth-lined side of the cone: x along it, from the wall's edge (y = 0) down to the back plate. z out of the cloth."""
    L = math.hypot(DEEP, A0 - A1)
    n, m = 46, 20
    u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(0, 1, m), indexing="ij")
    P = np.stack([u * (A0 + (A1 - A0) * v), v * L, np.zeros_like(u)], 2)
    g = Geo()
    _cloth(g, P, np.zeros((n, m, 3)) + [0, 0, 1.0], P[..., :2], "nomex", seed, 0.013, _hem(n, m, 1.5))
    return g


@part(res=0.7)
def _mouth(w=2.1):
    """The end wall round the alcove."""
    g = prism(rect(w, w), 0.004, "white-clean", c=0, side=False, z=-0.004, holes=[rect(2 * A0, 2 * A0, 0.05, 5)], hole_depth=0.03)
    return g.add(prism(rect(2 * A0 + 0.07, 2 * A0 + 0.07, 0.07, 5), 0.008, "alu-bead", c=0.0014, holes=[rect(2 * A0 - 0.004, 2 * A0 - 0.004, 0.05, 5)], hole_depth=0.02))


@part
def _flange(r=0.36):
    """The feed-through plate: a stepped, bolted disc."""
    g = lathe([(r, 0), (r, 0.014), (r * 0.985, 0.017), (r * 0.86, 0.017), (r * 0.84, 0.03), (r * 0.82, 0.032), (r * 0.72, 0.032), (r * 0.71, 0.030), (r * 0.675, 0.022), (0, 0.022)], "alu-cast", 64)
    for k in range(24):
        a = k / 24 * 2 * math.pi
        g.add(lathe([(0.0095, 0), (0.0095, 0.007), (0.0085, 0.008), (0.005, 0.008), (0.0045, 0.005), (0, 0.005)], "steel", 6, a0=k), place(math.cos(a) * r * 0.925, math.sin(a) * r * 0.925, 0.017))
    return g


def cone(g_, F, id="col:cone"):
    """F: the frame of the end wall."""
    g = Group("cone")
    g.add(_mouth())
    a = math.degrees(math.atan2(DEEP, A0 - A1))
    for k in range(4):
        # y of the cloth runs inwards and down, its face to the middle
        M = euler(0, 0, k * 90) @ Matrix(((1, 0, 0, 0), (0, math.cos(math.radians(a)), math.sin(math.radians(a)), -A0), (0, -math.sin(math.radians(a)), math.cos(math.radians(a)), 0), (0, 0, 0, 1)))
        g.add(_slope(k % 2), M=M)
        for q in range(7):
            g.add(stud(), M=M @ place((q - 3) * 0.22, 0.03, 0.006))
    g.add(plate(2 * A1 + 0.03, 2 * A1 + 0.03, 0.004, 0, "grey", 0), 0, 0, -DEEP - 0.004, res=0.6)
    # the way out to the platform
    p = Group("feedthrough")
    p.add(_flange())
    for i in range(6):
        t = math.radians(90 + i * 60)
        x, y = math.cos(t) * 0.155, math.sin(t) * 0.155
        p.add(connector(0.028, 0.05) if i % 3 else lid(0.034, "alu-bead"), x, y, 0.022)
        p.label(f"EF{i + 1}", x, y - 0.046, 0.0224, h=0.007)
    p.add(pod_ring(0.062), 0, 0, 0.022)
    p.control(f"{id}:vent", "knob", _valve(), 0, 0, 0.024, axis=(0, 0, -1), range=(0, 270), detents=[0, 90, 180, 270], value=0, shape="wrap", at=(0.052, 0, 0.036), out=(0, 0, 1), along=(0, 1, 0), radius=0.012, label="Vacuum line valve")
    p.label("EXTERNAL PLATFORM · FEED-THROUGH", 0, 0.276, 0.0324, h=0.0085)
    p.label("VENT TO SPACE", 0, -0.082, 0.0224, h=0.007)
    g.add(p, 0.02, 0.05, -DEEP)
    for i in (1, 2, 4, 5):
        t = math.radians(90 + i * 60)
        x, y, s = 0.02 + math.cos(t) * 0.155, 0.05 + math.sin(t) * 0.155, 1 if math.cos(t) > 0 else -1
        q = 0.03 * (i % 2)
        g.add(cable([(x, y, -DEEP + 0.07), (x + s * 0.02, y, -DEEP + 0.13 + q), (s * (0.36 + q), y - 0.10, -DEEP + 0.13), (s * (0.47 + q), -0.40, -0.26), (s * (0.55 + q), -0.62, -0.10), (s * (0.60 + q), -0.83, 0.010), (s * (0.60 + q), -0.92, 0.008)], 0.0085 if i % 2 else 0.006, ("cable-black", "cable-white")[i % 2], 8, tags=[f"EF{i + 1} P2"], seed=i))
    # the cross of seat track that everything hangs on
    for s in (-1, 1):
        g.add(box(0.05, 2 * A0 + 0.06, 0.035, "alu-bead", 0.003), s * 0.34, 0, 0.004)
        g.add(slim_track(1.5), s * 0.34, 0, 0.039)
    for y in (-0.30, 0.36):
        g.add(box(2 * A0 + 0.06, 0.05, 0.03, "alu-bead", 0.003), 0, y, 0.004 + 0.036)
        g.add(slim_track(1.5), 0, y, 0.070, rz=90)
    for i, (s, pg) in enumerate(((-1, "platform"), (1, "colsys"))):
        g.add(lv.monitor(f"{id}:mon{i + 1}", pg, i + 1, 0.34, 0.27, 0.06), s * 0.265, 0.30, 0.078, rx=6 if s < 0 else 4, ry=s * -4)
    cam = lv.still_camera("zoom", "CAM 7", True, 3)
    g.add(gear.arm([(0, 0, 0.0), (-0.05, -0.08, 0.10), (-0.10, 0.02, 0.17)]), -0.56, -0.30, 0.074)
    g.add(cam, -0.66, -0.20, 0.27, ry=16, rx=4)
    g.add(gear.audio_unit("col:far"), 0.52, -0.14, 0.078)
    g.add(gear.small_box(0.20, 0.13, 0.08, "blue-anod-dark", "VIDEO RECORDER 2", 4, 3), 0.04, -0.29, 0.075)
    g.add(gear.small_box(0.13, 0.10, 0.06, "alu-cast", "WIFI NODE 3", 6, 2), -0.24, -0.28, 0.075, rz=1.5)
    g.add(bundle([(-0.26, 0.17, 0.085), (-0.24, 0.02, 0.10), (-0.06, -0.1, 0.12), (-0.005, -0.15, 0.118), (0.0, -0.20, 0.116)], 3, 0.009, 7))
    g.add(bundle([(0.27, 0.17, 0.085), (0.30, 0.04, 0.11), (0.17, -0.10, 0.13), (0.086, -0.15, 0.118), (0.08, -0.20, 0.116)], 4, 0.010, 8))
    for x in (0.0, 0.08):
        g.add(plug(0.021, 0.034), x, -0.2255, 0.116, rx=-90)
    g.add(strip_lamp(0.8, 6), 0, A0 - 0.075, -0.13, rx=62)
    # around it
    g.add(gear.warning_panel("col:end"), -0.87, 0.46, 0.0, rz=90, s=0.9)
    g.add(gear.smoke_detector(), 0.90, 0.50, 0)
    g.add(grille(0.62, 0.13, "white", "louvre"), 0, 0.905, 0)
    for s in (-1, 1):
        g.add(handrail(1.054, "blue-anod"), s * 0.87, -0.18, 0.004, rz=90)
    g.label("DO NOT BLOCK\nCABIN AIR SUPPLY", 0.45, 0.905, 0.0006, style="plate", h=0.009)
    g.solid(1.5, 0.6, 0.14, 0, 0.1, 0)
    g_.add(g, M=F)


@part
def _valve():
    """A hand wheel with three spokes."""
    g = lathe([(0.013, 0), (0.013, 0.022), (0.016, 0.024), (0.016, 0.034), (0, 0.035)], "steel", 14)
    ring = [(0.055 * math.cos(a), 0.055 * math.sin(a), 0.030) for a in np.linspace(0, 2 * math.pi, 33)]
    g.add(tube(ring, 0.0065, "blue-anod", 9, smooth=False))
    for k in range(3):
        a = k * 2 * math.pi / 3
        g.add(tube([(0, 0, 0.028), (0.054 * math.cos(a), 0.054 * math.sin(a), 0.030)], 0.0045, "steel", 7, smooth=False))
    return g


# ---------------------------------------------------------------- the muscle machine
@part(res=0.8)
def _beam(L, w=0.075, h=0.05, mat="alu-bead", hole=0.012, pitch=0.06):
    """A machined beam along y with a row of holes."""
    n = int((L - 0.05) / pitch)
    H = [circle(hole, 12, 0, (k - (n - 1) / 2) * pitch) for k in range(n)]
    g = prism(rect(w, L, 0.006, 3), h, mat, c=0.0025, holes=H, hole_depth=0.02)
    return g.add(prism(rect(w * 0.6, L * 0.96), 0.0004, "void", c=0, side=False), place(0, 0, h - 0.02))


@part(res=1.0)
def _pad(w, h, d=0.06, dent=0.012, mat="nomex-black"):
    """A cushion: rounded all over, pressed in where backs lean, a seam round it."""
    n, m = 22, 26
    u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, m), indexing="ij")
    k = np.clip(1 - np.abs(u) ** 6, 0, 1) ** 0.4 * np.clip(1 - np.abs(v) ** 7, 0, 1) ** 0.4
    # edge points gather onto a rounded outline
    X, Y = u * w / 2, v * h / 2
    c = 0.045
    qx, qy = np.maximum(np.abs(X) - (w / 2 - c), 0), np.maximum(np.abs(Y) - (h / 2 - c), 0)
    r = np.hypot(qx, qy)
    f = np.where(r > c, c / np.maximum(r, 1e-9), 1)
    X, Y = np.sign(X) * (np.minimum(np.abs(X), w / 2 - c) + qx * f), np.sign(Y) * (np.minimum(np.abs(Y), h / 2 - c) + qy * f)
    Z = d * (0.35 + 0.65 * k) - dent * np.exp(-((u * 1.5) ** 2 + (v * 1.3) ** 2) * 1.4) * k + 0.0015 * noise3(np.stack([X, Y, X * 0], 2).reshape(-1, 3) * 24, 3).reshape(X.shape)
    P = np.stack([X, Y, Z], 2)
    N = np.cross(np.gradient(P, axis=0), np.gradient(P, axis=1))
    g = Geo()
    g.grid(P, N, np.stack([X, Y], 2), mat)
    o = np.concatenate([P[:, 0], P[-1, 1:], P[-2::-1, -1], P[0, -2:0:-1]])
    lo = o * [1, 1, 0]
    c0 = o.mean(0)
    side = np.stack([lo, o], 1)
    side = np.concatenate([side, side[:1]])
    nn = (side - c0) * [1, 1, 0]
    nn /= np.maximum(np.linalg.norm(nn, axis=2, keepdims=True), 1e-9)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(side[:, 0], axis=0), axis=1))])
    g.grid(side, nn, np.stack([np.stack([s, s], 1), np.stack([s * 0, s * 0 + d], 1)], 2), mat)
    return g.add(tube([tuple(p + [0, 0, 0.001]) for p in o[::2]] + [tuple(o[0] + [0, 0, 0.001])], 0.0022, "grey-dark", 5, smooth=False, cap=False))


@part
def _drum(r=0.115, L=0.17):
    """The motor: a finned drum along z."""
    P = [(0, 0), (r * 0.8, 0), (r * 0.8, 0.01)]
    n = 9
    for k in range(n):
        z = 0.012 + k * (L - 0.05) / n
        P += [(r * 0.9, z), (r * 0.9, z + 0.004), (r, z + 0.005), (r, z + 0.0095), (r * 0.9, z + 0.0105)]
    P += [(r * 0.92, L - 0.034), (r, L - 0.03), (r, L - 0.006), (r * 0.95, L), (r * 0.5, L), (r * 0.48, L - 0.008), (0, L - 0.008)]
    return lathe(P, "black-anod", 36)


def muscle(id):
    """The chair that measures how hard a leg or an arm can push: a motor drum, its lever, black cushions, belts. Frame: a wall's."""
    g = Group("muscle")
    z0 = -0.20
    for s in (-1, 1):
        g.add(_beam(1.5), s * 0.36, 0, z0)
        for y in (-0.72, 0.72):
            g.add(box(0.12, 0.07, 0.10, "alu-cast", 0.004, r=0.01), s * 0.36, y, z0 - 0.08)
    for y in (-0.62, -0.02, 0.60):
        g.add(_beam(0.80, 0.06, 0.045), 0, y, z0 + 0.048, rz=90)
    # back rest, head rest, seat
    g.add(plate(0.36, 0.56, 0.018, 0.04, "alu-bead", 0.003), -0.06, 0.30, z0 + 0.095)
    g.add(_pad(0.40, 0.60, 0.075), -0.06, 0.30, z0 + 0.113)
    g.add(_pad(0.24, 0.13, 0.055, 0.008), -0.06, 0.69, z0 + 0.115)
    S = place(-0.06, -0.13, z0 + 0.13, rx=-52)
    g.add(plate(0.36, 0.34, 0.018, 0.04, "alu-bead", 0.003), M=S)
    g.add(_pad(0.40, 0.38, 0.07), M=S @ place(0, 0, 0.018))
    g.add(box(0.05, 0.05, 0.17, "alu-cast", 0.004), -0.06, -0.12, z0 + 0.05)
    # belts: two over the shoulders, one across the lap, their buckles open
    for s in (-1, 1):
        x = -0.06 + s * 0.085
        g.add(unique(strap([(x, 0.605, z0 + 0.10), (x, 0.60, z0 + 0.19), (x - s * 0.005, 0.46, z0 + 0.196), (x - s * 0.02, 0.25, z0 + 0.192), (x - s * 0.045, 0.10, z0 + 0.20 + 0.03 * (s > 0)), (x - s * 0.03, 0.0, z0 + 0.225)], 0.045, [(0, 1, 0), (0, 0.5, 1), (0, 0, 1), (0, 0, 1), (0, 0.2, 1), (0, 0.4, 1)], "webbing-black", 0.002), "belt", 0.7))
        g.add(soft.buckle(), x - s * 0.02, 0.22, z0 + 0.197, rz=s * 6)
    g.add(unique(strap([(-0.27, -0.02, z0 + 0.10), (-0.28, -0.06, z0 + 0.20), (-0.15, -0.12, z0 + 0.255), (0.03, -0.10, z0 + 0.262), (0.16, -0.05, z0 + 0.20), (0.15, -0.02, z0 + 0.10)], 0.045, [(-1, 0, 0), (-1, 0, 0.6), (0, 0.3, 1), (0, 0.3, 1), (1, 0, 0.6), (1, 0, 0)], "webbing-black", 0.002), "belt", 0.7))
    # the motor on its slide at the right, its lever and shin pad
    X = 0.36
    g.add(box(0.13, 0.26, 0.05, "alu-cast", 0.004, r=0.012), X, -0.20, z0 + 0.05)
    g.add(_drum(), X - 0.105, -0.20, z0 + 0.225, ry=90)
    lever = Group("lever")
    lever.add(lathe([(0.052, 0), (0.052, 0.022), (0.045, 0.026), (0.018, 0.026), (0.016, 0.034), (0, 0.034)], "steel", 28), 0, 0, 0, ry=-90)
    lever.add(_beam(0.40, 0.044, 0.018, "steel", 0.007, 0.04), M=place(-0.012, -0.20, 0.0) @ euler(0, -90, 0))
    lever.add(lathe([(0.014, 0), (0.014, 0.16)], "steel", 14), -0.02, -0.36, 0.0, ry=-90)
    lever.add(unique(lathe([(0.012, 0), (0.05, 0.002), (0.055, 0.012), (0.055, 0.128), (0.05, 0.138), (0.012, 0.14)], "nomex-black", 22), "shin", 1.0), -0.034, -0.36, 0.0, ry=-90)
    lever.label("LEVER 3 · KNEE", -0.0305, -0.12, 0, h=0.006, M=place(-0.0306, -0.12, 0, ry=-90) @ euler(0, 0, 90))
    lever.handhold((-0.05, -0.36, 0), (-0.16, -0.36, 0), 0.05, (0, 0, 1))
    g.control(f"{id}:lever", "lever", lever, X - 0.107, -0.20, z0 + 0.225, axis=(-1, 0, 0), range=(0, 55), value=0, shape="wrap", at=(-0.11, -0.36, 0.05), out=(0, 0, 1), along=(1, 0, 0), radius=0.05, label="Knee lever")
    for s in (-1, 1):   # arm rests with grips
        g.add(lathe([(0.014, 0), (0.014, 0.14)], "steel", 14), -0.06 + s * 0.245, 0.06, z0 + 0.10)
        g.add(lathe([(0.013, 0), (0.0185, 0.002), (0.0195, 0.02), (0.0195, 0.10), (0.0185, 0.112), (0.0, 0.114)], "nomex-black", 18), -0.06 + s * 0.245, 0.06, z0 + 0.225)
        g.handhold((-0.06 + s * 0.245, 0.06, z0 + 0.235), (-0.06 + s * 0.245, 0.06, z0 + 0.33), 0.02, (s, 0, 0))
    # its control box on the other beam
    c = Group()
    c.add(box(0.17, 0.24, 0.07, "white-clean", 0.003, r=0.008))
    c.add(display("pulse", 0.13, 0.05), 0, 0.07, 0.07)
    knob(c, f"{id}:force", -0.035, -0.015, 0.07, "Force limit", 0.021, value=30)
    knob(c, f"{id}:speed", 0.04, -0.015, 0.07, "Lever speed", 0.021, value=-70)
    c.label("FORCE", -0.035, 0.018, 0.0704, h=0.0052)
    c.label("SPEED", 0.04, 0.018, 0.0704, h=0.0052)
    button(c, f"{id}:go", -0.035, -0.075, 0.07, "Start test", 0.036, 0.026, "key-lit")
    button(c, f"{id}:off", 0.04, -0.075, 0.07, "Stop test", 0.036, 0.026, "plastic-red")
    c.label("START", -0.035, -0.099, 0.0704, h=0.0052)
    c.label("STOP", 0.04, -0.099, 0.0704, h=0.0052)
    g.add(c, -0.40, 0.42, z0 + 0.05, ry=8)
    g.add(plate(0.044, 0.25, 0.0016, 0.004, "white-clean", 0.0004), 0.36, 0.45, z0 + 0.0502)
    g.label("MUSCLE LAB", 0.36, 0.45, z0 + 0.0522, h=0.017, rz=90)
    for s in (-1, 1):
        g.add(pin(0.0035), 0.36, 0.45 + s * 0.115, z0 + 0.0518)
    g.label("CAUTION\nMOVING LEVER\nBELT UP FIRST", 0.36, 0.17, z0 + 0.0508, style="caution", h=0.006, w=0.07, hh=0.05)
    g.add(cable([(-0.40, 0.29, z0 + 0.07), (-0.42, 0.18, z0 + 0.10), (-0.40, -0.10, z0 + 0.07), (-0.30, -0.40, z0 + 0.10), (0.0, -0.45, z0 + 0.12), (0.22, -0.40, z0 + 0.14), (0.31, -0.30, z0 + 0.20)], 0.006, "cable-black", tags=["ML W4 P1"], seed=6))
    g.solid(0.95, 1.5, 0.14, 0, 0, z0)
    return g


@part
def _strip_tray(L):
    g = prism(rect(L, 0.05, 0.012, 3), 0.018, "alu-bead", c=0.002, holes=[rect(L - 0.024, 0.030, 0.008, 3)], hole_depth=0.005)
    return g.add(prism(rect(L - 0.024, 0.030, 0.008, 3), 0.0004, "lens", c=0, side=False), place(0, 0, 0.0135))


def strip_lamp(L, power):
    """A slim work light, for the corners that the ceiling lamps do not reach."""
    g = Group("striplamp")
    g.add(_strip_tray(L))
    g.lamp(L - 0.05, 0.028, 0, 0, 0.0195, power=power, color=(1.0, 0.98, 0.95))
    return g
