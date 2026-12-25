"""The Cupola, under Tranquility: a ring with the robotics workstation, and below it the dome: six sloping trapezoid windows round one
circular one. Black inside, so that the glass shows the Earth and not the room. All of it is written upright (+y up), for someone who
floats in from above and looks out level or down."""
import math
import numpy as np
from mathutils import Matrix, Vector
from kit import gear, living as lv, soft, structure as st
from kit.geo import basis, circle, euler, place, prism, rect
from kit.parts import *
from kit.scene import Group, rng

CX = -6.1
TOP, RIM, FLOOR = -1.62, -2.12, -2.98       # the ceiling, where the windows start, the sill of the round window
RA, FA = 1.22, 0.64                         # from the middle to a face, at the rim and at the floor
SHELL = -1.11                               # Tranquility's deck begins here
TEXEL = 0.0050
SIZE = 2048
ROOM = ((CX - 1.15, FLOOR, -1.15), (CX + 1.15, TOP, 1.15))
AIR = ((CX - 1.12, -2.9, -1.12), (CX + 1.12, -1.12, 1.12))
CELL = 0.14

T30 = math.tan(math.radians(30))
SLANT = math.hypot(RA - FA, RIM - FLOOR)
HT, HB = RA * T30, FA * T30                 # half widths of a sloping face, top and bottom
WY = 0.295                                  # half height of a window
half = lambda y: (HT + HB) / 2 + (HT - HB) * y / SLANT
PANE = lv.rounded([(-half(-WY) + 0.158, -WY), (half(-WY) - 0.158, -WY), (half(WY) - 0.158, WY), (-half(WY) + 0.158, WY)], 0.075, 7)
ROUND = circle(0.40, 64)
# What the eye meets between the room and the glass: polished steps, seals the colour of brick, black baffles.
STEPS = [(0.022, 0.006, "matt-anod"), (0.007, 0.004, "alu-bead"), (0.012, 0.004, "matt-anod"), (0.005, 0.003, "seal-dark"), (0.012, 0.004, "alu-bead"),
         (0.014, 0.003, "matt-anod"), (0.005, 0.003, "seal-dark"), (0.016, 0.004, "alu-bead"), (0.03, 0.001, "matt-anod")]
SIDES = {"DECK": "AFT", "OVHD": "FWD"}


def out(i):
    a = math.radians(30 + 60 * i)
    return Vector((math.cos(a), 0, math.sin(a)))


def face(i, y=0.0, z=0.0):
    """A sloping face: x right, y up the slope, z into the room; origin at its middle. Faces 0..5 as `cupola:0`… of the old module."""
    n = out(i)
    up = (n * (RA - FA) + Vector((0, RIM - FLOOR, 0))) / SLANT
    at = Vector((CX, (RIM + FLOOR) / 2, 0)) + n * (RA + FA) / 2
    return basis(at, n.cross(Vector((0, 1, 0))), up) @ place(0, y, z)


def side(i, y=0.0, z=0.0):
    """The upright wall over face i."""
    n = out(i)
    return basis(Vector((CX, (TOP + RIM) / 2, 0)) + n * RA, n.cross(Vector((0, 1, 0))), (0, 1, 0)) @ place(0, y, z)


def edge(k, low=False):
    """Corner k of the dome (between faces k-1 and k): at the rim or at the floor."""
    a = math.radians(60 * k)
    r = (FA if low else RA) / math.cos(math.radians(30))
    return Vector((CX + math.cos(a) * r, FLOOR if low else RIM, math.sin(a) * r))


def window(n, i):
    """One sloping window with its frame, bolts, tags, pull tab."""
    g = Group("window")
    h = SLANT / 2
    R = rng(i + 5)
    g.add(prism([(-HB, -h), (HB, -h), (HT, h), (-HT, h)], 0.004, "matt-black", c=0, holes=[lv.grown(PANE, 0.05)], z=-0.004, side=False), res=1.0)
    g.add(lv.frame_ring(PANE, 0.066, 0.02, "matt-black"))
    g.add(lv.sash(PANE, STEPS))
    for x, y, a in lv.along(lv.grown(PANE, 0.050), 0.047):
        g.add(lv.cap_bolt(), x, y, 0.02, rz=(x * 9e3) % 60)
    for x, y, a in lv.along(lv.grown(PANE, 0.019), 0.094):
        g.add(rivet(0.0032, "steel-dark"), x, y, 0.02)
    # knobs of the scratch pane, the orange tabs, the numbers stuck beside them
    for k, (x, y, a) in enumerate(lv.along(lv.grown(PANE, 0.034), 0.36, 0.06)):
        g.add(lv.thumb_knob(), x, y, 0.02)
        x2, y2 = x + math.cos(math.radians(a)) * 0.026, y + math.sin(math.radians(a)) * 0.026
        g.label(str(k + 1), x2, y2, 0.0204, h=0.0052, style="plate", rz=a if abs(a) < 95 else a + 180)
    g.add(lv.pull_tab(), 0.03, WY + 0.012, 0.02)
    g.label(f"CUP1_W{n}", 0.105, WY + 0.036, 0.0204, h=0.0088, style="sign")
    g.label("DO NOT TOUCH GLASS", -0.1, -WY - 0.036, 0.0204, h=0.0046, style="plate")
    # Velcro and paper tags on the black, never twice the same
    for k in range(5):
        s = R.choice((-1, 1))
        y = R.uniform(-0.2, 0.24)
        x = s * (half(y) - 0.055)
        g.add(velcro(0.03, 0.03, R.choice(("velcro", "velcro-black", "velcro"))), x, y, 0.0, rz=s * -17.5)
    y = -WY - 0.115
    if i % 2:
        part_label(g, half(y) - 0.17, y, 0.0004, (f"MULLION PNL WIN{n}", f"P/N 683-50{i}12-1"), 0.0026)
    else:
        g.label(f"R LWR PNL {n}", -half(y) + 0.17, y, 0.0004, h=0.0065, style="plate")
    lv.shutter_wheel(g, f"cup:shutter:{i}", (-0.2, 0.22)[i % 2], h - 0.074, 0.0, label=f"Window {n} shutter", n=n)
    lv.shutter(g, f"shutter:{i}", lv.grown(PANE, 0.03), f"cup:shutter:{i}", WY + 0.052, -0.155, n)
    for x in (-HT + 0.12, HT - 0.12, 0.0):
        g.add(quarter(0.009), x, h - 0.03, 0)
    for z in (-0.034, -0.105):
        g.glass(lv.grown(PANE, -0.016 if z > -0.08 else -0.026), 0, 0, z)
    g.lamp(0.66, 0.5, 0, 0, -0.112, power=3.0, color=(0.66, 0.82, 1.0), layer="day")
    return g


def floor(g):
    """The round window, straight down."""
    M = basis((CX, FLOOR, 0), (1, 0, 0), (0, 0, -1))
    k = Group("nadir")
    hexagon = [(math.cos(math.radians(60 * i)) * FA / math.cos(math.radians(30)), math.sin(math.radians(60 * i)) * FA / math.cos(math.radians(30))) for i in range(6)]
    hexagon = [(x * 1.012, y * 1.012) for x, y in hexagon]      # under the sloping faces' feet: no slit to space between them
    k.add(prism(hexagon, 0.004, "matt-black", c=0, holes=[circle(0.47, 64)], z=-0.004, side=False))
    k.add(lv.frame_ring(ROUND, 0.085, 0.024, "matt-black"))
    k.add(lv.sash(ROUND, STEPS, 0.024))
    # the outer ring is bare metal cut into short segments, as if it had teeth
    k.add(lv.frame_ring(circle(0.452, 64), 0.022, 0.030, "alu-bead", 0.002))
    for x, y, a in lv.along(circle(0.463, 72), 0.0405):
        k.add(box(0.0035, 0.022, 0.0012, "void", 0), x, y, 0.0295, rz=a)
    for x, y, a in lv.along(circle(0.432, 72), 0.047):
        k.add(lv.cap_bolt(), x, y, 0.024, rz=(x * 9e3) % 60)
    for i, (x, y, a) in enumerate(lv.along(circle(0.414, 72), 0.33, 0.03)):
        k.add(lv.thumb_knob(), x, y, 0.024)
        k.label(str(i + 1), x + math.cos(math.radians(a)) * 0.026, y + math.sin(math.radians(a)) * 0.026, 0.0244, h=0.0052, style="plate", rz=a + 180)
    for a in (40, 220):
        k.add(lv.pull_tab(), math.cos(math.radians(a)) * 0.415, math.sin(math.radians(a)) * 0.415, 0.024, rz=a - 90)
    k.label("CUP1_W7", 0.0, 0.512, 0.0004, h=0.0088, style="sign")
    k.label("NADIR", 0.0, -0.512, 0.0004, h=0.0088, style="tag")
    lv.shutter_wheel(k, "cup:shutter:nadir", 0.545, 0.0, 0.0, rz=-90, label="Round window shutter", n=7)
    lv.shutter(k, "shutter:nadir", circle(0.43, 64), "cup:shutter:nadir", 0.452, -0.155, 7)
    for z in (-0.03, -0.1):
        k.glass(circle(0.385, 48), 0, 0, z)
    k.lamp(0.62, 0.62, 0, 0, -0.112, power=3.4, color=(0.66, 0.82, 1.0), layer="day")
    g.add(k, M=M)


def dome(g):
    for i in range(6):
        g.add(window(i + 1, i), M=face(i))
    floor(g)
    for k in range(6):
        a, b = edge(k, True), edge(k)
        m = Vector((math.cos(math.radians(60 * k)), 0, math.sin(math.radians(60 * k))))
        up = (b - a).normalized()
        M = basis((a + b) / 2, m.cross(Vector((0, 1, 0))), up)
        L = (b - a).length
        # the strut that covers the joint, its bolts in two rows
        s = Group("strut")
        s.add(plate(0.088, round(L - 0.01, 4), 0.02, 0.004, "matt-anod", 0.003), 0, 0, 0.014)
        for q in range(9):
            for x in (-0.033, 0.033):
                s.add(lv.cap_bolt(0.0046), x, -L / 2 + 0.06 + q * (L - 0.12) / 8, 0.034)
        if k in (0, 1, 3, 4):
            s.add(handrail(0.546, "blue-anod"), 0, 0.14, 0.034, rz=90)
        else:
            s.add(handrail(0.216, "blue-anod"), 0, 0.28, 0.034, rz=90)
            s.add(cable_clip(0.006, "steel"), 0.0, 0.0, 0.034)
            s.add(velcro(0.05, 0.05), 0.0, -0.09, 0.034)
        s.label(f"CUP1 STRUT {'ABCDEF'[k]}", 0, -0.245, 0.0344, h=0.0052, style="plate", rz=90)
        g.add(s, M=M)
        # where strut, floor and rim meet
        F = basis(edge(k, True) + Vector((0, 0.004, 0)) - m * 0.05, m.cross(Vector((0, 1, 0))), (0, 1, 0)) @ place(0, 0, 0, rx=-90)
        g.add(plate(0.11, 0.1, 0.012, 0.03, "matt-anod", 0.003), M=F)
        g.add(lv.cap_bolt(0.006), M=F @ place(0, 0, 0.012))


def r_out():
    return RA / math.cos(math.radians(30))


def ring(g):
    """The drum over the windows: closeouts, a track all round, the ceiling with the way up."""
    H = TOP - RIM
    W = 2 * RA * T30
    for i in range(6):
        s = Group("side")
        s.add(plate(round(W + 0.06, 4), round(H + 0.05, 4), 0.003, 0, "matt-black", 0), 0, 0, -0.05, res=0.4)
        if i in (0, 2):
            s.add(soft.cover(W - 0.06, H - 0.13, "nomex-umber", i, 0.07, 0.4, "webbing-black", pin=0.2), 0, 0.022, -0.012)
            for y in (0.200, -0.156):       # battens hold the cloth down along its edges
                s.add(box(round(W - 0.05, 4), 0.026, 0.036, "matt-anod", 0.0015), 0, y, -0.014, res=0.4)
                for k in range(6):
                    s.add(screw(0.004), (k - 2.5) * W / 6.4, y, 0.022)
        else:
            for x in (-W / 4, W / 4):
                p = panel(W / 2 - 0.03, H - 0.09, ("grey-dark", "matt-black")[i % 2], 0.004, 0.006, step=0.17)
                s.add(p, x, 0.02, -0.012)
        for y in (-H / 2 + 0.02, H / 2 - 0.02):
            s.add(box(round(W - 0.01, 4), 0.036, 0.05, "alu", 0.0015), 0, y, -0.05)
            s.add(track(W - 0.06), 0, y, 0.0, rz=90)
        for k in (-1, 1):
            s.add(cable_clip(0.006), k * W * 0.36, -H / 2 + 0.05, 0.0)
        g.add(s, M=side(i))
    for k in range(6):  # the posts that close the corners
        m = Vector((math.cos(math.radians(60 * k)), 0, math.sin(math.radians(60 * k))))
        P = basis(Vector((CX, (TOP + RIM) / 2, 0)) + m * (r_out() - 0.034), m.cross(Vector((0, 1, 0))), (0, 1, 0))
        g.add(plate(0.082, round(H, 4), 0.012, 0.004, "matt-anod", 0.003), M=P)
        for y in (-0.19, 0.0, 0.19):
            g.add(quarter(0.009), M=P @ place(0, y, 0.012))
    c = Group("ceiling")
    r = (RA + 0.055) / math.cos(math.radians(30))     # out over the track, so that no slit is left above it
    c.add(prism([(math.cos(math.radians(60 * i)) * r, math.sin(math.radians(60 * i)) * r) for i in range(6)], 0.004, "grey", c=0, holes=[st.opening(st.E + 0.1, 0.24)], z=-0.004, side=False), res=0.7)
    c.add(st.hatch_ring(st.E, "alu-cast"))
    for i in range(4):
        for s in (-0.19, 0.19):
            c.add(st.bumper(0.3, "nomex-black"), M=euler(0, 0, i * 90) @ place(s, st.E + 0.06, 0.05))
        for k in range(4):
            c.add(screw(0.005), M=euler(0, 0, i * 90) @ place((k - 1.5) * 0.2, st.E + 0.093, 0.0495))
    c.label("TO NOD 3 ↑", 0, st.E + 0.17, 0.0005, h=0.03)
    c.label("HATCH", 0, -st.E - 0.17, 0.0005, h=0.03)
    # two lamps, turned low: nobody wants a lit room in front of the window
    lamp(c, "cup:lamp1", -0.86, 0.0, 0.004, M=place(-0.88, 0, 0.004, rz=90), power=5.0, color=(1.0, 0.96, 0.9))
    lamp(c, "cup:lamp2", 0.86, 0.0, 0.004, M=place(0.88, 0, 0.004, rz=90), power=5.0, color=(1.0, 0.96, 0.9))
    c.add(emergency_lamp(), -0.45, 0.83, 0.004)
    c.lamp(0.105, 0.03, -0.45, 0.83, 0.026, power=60, color=(1.0, 0.86, 0.6), layer="emergency")
    c.add(gear.smoke_detector(), 0.42, 0.83, 0.004)
    g.add(c, M=basis((CX, TOP, 0), (1, 0, 0), (0, 0, 1)))
    # up into Tranquility
    V = st.vestibule(round(SHELL - TOP, 3), 4)
    for k, *_ in V.items:  # this tunnel goes up: its walls are not a deck and a ceiling
        for t in getattr(k, "labels", ()):
            if t[0]["t"] in SIDES:
                t[0]["t"] = SIDES[t[0]["t"]]
    g.add(V, M=basis((CX, SHELL, 0), (1, 0, 0), (0, 0, 1)))
    g.lamp(1.0, 1.0, M=basis((CX, SHELL + 0.02, 0), (1, 0, 0), (0, 0, 1)), power=1.1, color=(1, 0.98, 0.94))


def workstation(g):
    """The arm's controls, over the window that looks aft: three monitors, the panel, a hand controller on either side, a laptop beyond each."""
    U = side(4)
    k = Group("rws")
    # the frame that carries it: two uprights and a cross tube
    for s in (-1, 1):
        k.add(box(0.045, 0.40, 0.045, "alu-bead", 0.003, r=0.004), s * 0.24, 0.03, 0.0)
        k.add(box(0.045, 0.045, 0.17, "alu-bead", 0.003, r=0.004), s * 0.24, -0.17, 0.0)
    k.add(lv.monitor("cup:mon2", "rws2", 2), 0, 0.09, 0.075, rx=8)
    for s, n in ((-1, 1), (1, 3)):
        k.add(lv.monitor(f"cup:mon{n}", f"rws{n}", n), s * 0.325, 0.09, 0.117, M=place(s * 0.325, 0.09, 0.117) @ euler(0, -s * 24, 0) @ euler(8))
        k.add(gear.arm([(0, 0, 0.01), (0, 0.0, 0.06), (s * -0.03, 0.0, 0.10)]), s * 0.42, 0.09, 0.0)
    k.add(lv.control_panel("cup:dcp"), 0, -0.215, 0.27, rx=-52)
    k.add(lv.trans_controller("cup:thc"), 0, 0, 0, M=place(-0.36, -0.2, 0.17) @ euler(-38, 0, 0) @ euler(0, 14, 0))
    k.add(lv.rot_controller("cup:rhc"), 0, 0, 0, M=place(0.36, -0.21, 0.17) @ euler(-62, 0, 0))
    for s in (-1, 1):
        k.add(box(0.05, 0.05, 0.17, "matt-anod", 0.004, r=0.005), s * 0.36, -0.2, 0.0)
    # its cables, from the outlets behind it
    for q, (a, b, m, r) in enumerate((((-0.12, 0.0, 0.1), (-0.17, -0.235, 0.24), "cable-black", 0.0045), ((0.10, 0.0, 0.1), (0.17, -0.235, 0.24), "cable-black", 0.0045), ((-0.3, -0.03, 0.1), (-0.40, -0.22, 0.12), "cable-grey", 0.004), ((0.3, -0.03, 0.1), (0.40, -0.22, 0.12), "cable-grey", 0.004))):
        a, b = Vector(a), Vector(b)
        mid = (a + b) / 2 + Vector((0.05 * (1 if a.x > 0 else -1), 0.0, -0.05))
        k.add(cable([a, a + Vector((0, -0.03, -0.02)), mid, b + Vector((0, 0.02, -0.03)), b], r, m, ends=(True, True), tags=[f"RWS P{q + 1}"], seed=q))
    g.add(k, M=U)
    # laptops, where the old ones hung
    for id, i, page, tag, turn in (("cup:laptop:7", 5, "rws3", "RWS 1", 10), ("cup:laptop:8", 3, "eps", "RWS 2", -10)):
        n = out(i)
        at = Vector((CX, RIM + 0.015, 0)) + n * 0.76  # near enough to reach the edge of an open lid
        M = basis(at, n.cross(Vector((0, 1, 0))), n + Vector((0, -0.18, 0))) @ euler(0, 0, turn)
        g.add(gear.laptop(id, page, tag, "RWS laptop"), M=M)
        g.add(plate(0.34, 0.24, 0.01, 0.012, "alu-bead", 0.002), M=M @ place(0, 0, -0.012))
        S = side(i, -0.23, 0.004)
        inv = S.inverted()
        g.add(gear.arm([(0, 0, 0.02), inv @ (M @ Vector((0.1, 0.10, -0.075))), inv @ (M @ Vector((0, 0.0, -0.032)))]), M=S)
        for s, m, tg in ((-1, "cable-black", "PWR"), (1, "cable-blue", "ETH")):
            a = M @ Vector((s * 0.178, 0.06 if s < 0 else 0.085, 0.011))
            o = M.to_3x3() @ Vector((s, 0, 0))
            b = side(i, 0.02, 0.0) @ Vector((s * 0.33, 0, 0.03))
            g.add(cable([a, a + o * 0.05, a + o * 0.1 + n * 0.09 + Vector((0, 0.05, 0)), b - n * 0.09 + Vector((0, -0.05, 0)), b - n * 0.03, b], 0.0032, m, ends=(False, True), tags=[f"{tg} W0{i}{s + 3}"], seed=i * 3 + s))
        for s in (-1, 1):
            g.add(connector(0.011), M=side(i, 0.02, -0.008) @ place(s * 0.33, 0, 0))


def clutter(g):
    R = rng(31)
    # cameras on arms at the forward windows, looking out
    for i, lens, tag, dx, dy, dz in ((0, "tele", "D5 · 400", -0.10, -2.02, 0.62), (2, "zoom", "D5 · 24-70", 0.12, -2.13, 0.80)):
        n = out(i)
        t = n.cross(Vector((0, 1, 0)))
        at = Vector((CX, dy, 0)) + n * dz + t * dx
        aim = (face(i) @ Vector((dx * 0.7, 0, 0)) - at).normalized()
        r = Vector((0, 1, 0)).cross(aim).normalized()
        M = basis(at, r, aim.cross(r))
        g.add(lv.still_camera(lens, tag, False, seed=i), M=M)
        S = side(i, -0.23, 0.004) @ place(0.3 if dx < 0 else -0.3, 0, 0)
        inv = S.inverted()
        shoe = M @ (Vector((0, -0.092, 0.12)) if lens == "tele" else Vector((0, -0.06, -0.026)))
        g.add(gear.arm([(0, 0, 0.02), inv @ (shoe * 0.45 + S.translation * 0.55 + Vector((0, -0.10, 0)) - n * 0.03), inv @ (shoe + (Vector((0, -0.012, 0))))]), M=S)
    # forward wall: talk-back, outlets, a smoke of cables
    F = side(1)
    g.add(gear.audio_unit("cup"), M=F @ place(-0.42, 0.03, -0.008))
    g.add(gear.outlet_panel(4, 3, "cup", 0.34, 0.095), M=F @ place(-0.09, 0.13, -0.008))
    g.add(gear.small_box(0.16, 0.12, 0.07, "alu-cast", "VIDEO SWITCH 2", 5, 3), M=F @ place(-0.09, -0.02, -0.008))
    b = soft.bag(0.36, 0.26, 0.15, "nomex-umber", 2, tag="CAMERA BAG 2", contents="LENSES · CARDS", web="webbing-black")
    g.add(b, M=F @ place(0.42, 0.02, -0.006, rz=-3))
    # soft walls: things strapped and clipped to them
    A, B = side(0), side(2)
    g.add(soft.zipbag(0.16, 0.2, 1, "LENS CLOTHS\nDRY WIPES ONLY"), M=A @ place(-0.42, 0.02, 0.028, rz=5))
    sheet(st_at(g, A), 0.42, 0.03, 0.03, 0.13, 0.17, 3, "EARTH TARGETS · TODAY", 2)
    g.add(coil(0.075, 5, 0.0032, "cable-black", 4), M=A @ place(0.1, 0.05, 0.03))
    g.add(coil(0.085, 4, 0.004, "cable-blue", 8), M=B @ place(-0.38, 0.02, 0.03))
    g.add(lv.camera_lens("wide"), M=B @ place(0.40, 0.09, 0.028))
    g.add(velcro(0.08, 0.08), M=B @ place(0.40, 0.09, 0.024))
    g.add(gear.small_box(0.15, 0.11, 0.05, "matt-black", "CAM BATT CHGR", 12, 2), M=B @ place(0.16, 0.05, 0.026))
    sheet(st_at(g, B), -0.12, 0.04, 0.03, 0.12, 0.16, -4, "WINDOW CARE", 5)
    for i, title in ((3, "WINDOW OPS"), (5, "ARM MALF")):
        S = side(i)
        s = 1 if i == 3 else -1
        sheet(st_at(g, S), -s * 0.05, 0.10, 0.0, 0.14, 0.19, s * 2, title, i + 3)
        g.add(gear.small_box(0.13, 0.17, 0.055, ("alu-cast", "matt-black")[i == 5], ("PRESS SHIELD CTRL", "HEATER CTRL")[i == 5], i + 20, 2), M=S @ place(s * 0.50, 0.06, -0.008))
        for x, y in ((0.12, 0.16), (0.21, 0.09), (-0.2, 0.17), (-0.36, 0.1), (-0.6, 0.12)):
            g.add(velcro(0.05, 0.025), M=S @ place(s * x, y, -0.008, rz=(x * 900) % 90 // 45 * 90))
    # cables along the rim, clipped at the corners, from one end of the ring to the other
    for q, (dy, dr, r, m) in enumerate(((0.05, 0.05, 0.0045, "cable-white"), (0.064, 0.062, 0.0036, "cable-blue"), (0.036, 0.058, 0.0055, "cable-black"))):
        pts = []
        for i in (5, 0, 1, 2, 3):
            for x in (-0.5, -0.17, 0.17, 0.5):
                pts.append(side(i) @ Vector((x, -0.25 + dy + R.uniform(-0.012, 0.012), dr + R.uniform(-0.014, 0.01))))
        g.add(cable([side(5) @ Vector((-0.50, 0.02, -0.01)), side(5) @ Vector((-0.55, -0.05, 0.05)), *pts, side(3) @ Vector((0.55, -0.05, 0.05)), side(3) @ Vector((0.50, 0.02, -0.01))], r, m, ends=(True, True), tags=[f"CUP W{R.randint(100, 999)}", f"P{q + 2}"], seed=q + 40))
    # a microphone lead that crosses a window's corner, as they always do
    J = face(0) @ place(0.44, 0.40, 0.004)
    P = side(1) @ place(-0.37, -0.07, 0.062)       # the audio unit's right-hand jack
    a, c = P @ Vector((0, 0, 0)), J @ Vector((0, 0, 0.026))
    g.add(connector(0.010, 0.026, "matt-anod"), M=J)
    g.add(cable([a, P @ Vector((0, 0, 0.03)), P @ Vector((0, -0.03, 0.06)), a.lerp(c, 0.5) + Vector((0, -0.16, -0.08)), J @ Vector((0.02, -0.01, 0.10)), J @ Vector((0, 0, 0.055)), c], 0.003, "cable-white", ends=(True, "cable-black"), tags=["MIC 2"], seed=77))
    # rails over the windows
    for i in (0, 2, 3, 5):
        g.add(handrail(0.546), M=side(i, -0.23, 0.0045) @ place(-0.32 if i in (0, 3) else 0.32, 0, 0))
    g.add(handrail(1.054), M=side(1, -0.23, 0.0045))
    for i, x, prop, how in ((2, 0.02, "camera", "velcro"), (0, -0.2, "torch", "velcro")):
        S = side(i, 0.21, 0.0)
        g.stow(prop, how=how, M=S @ place(x, 0, 0.004))


def st_at(g, M):
    k = Group()
    g.add(k, M=M)
    return k


def build():
    g = Group("cup")
    dome(g)
    ring(g)
    workstation(g)
    clutter(g)
    for i in range(6):
        g.point(f"cupola:{i}", "cupola", "Cupola window", Vector((CX, -2.1875, 0)) + out(i) * 0.4345)
    g.point("cupola:nadir", "cupola", "Cupola window", (CX, -2.35, 0))
    for id, i in (("cup:laptop:7", 5), ("cup:laptop:8", 3)):
        g.point(id, "laptop", "RWS laptop", Vector((CX, -2.02, 0)) + out(i) * 0.5)
    return g
