"""PMA-1, the old joint between the American and the Russian halves: from Unity (z = −3.0) aft to Zarya (z = −4.6). A bare tapered shell that
the crews have filled with white cargo bags, so that what is left is a soft, narrow passage with a red duct and all the cables in it."""
import math
import numpy as np
from mathutils import Matrix, Vector
from kit import gear, node, soft
from kit.geo import Geo, basis, box, circle, euler, place, prism, rect, strap
from kit.parts import *
from kit.scene import Group, rng, unique
from kit.structure import E, opening
from pma2 import _end

Z0, Z1 = -3.0, -4.6
WIDE, NARROW = (0.0, 0.10, 1.03), (0.0, 0.0, 0.79)
CA, CB = -3.08, -4.50
R1 = 0.475                       # Zarya's round way through
TEXEL = 0.005
SIZE = 2048
ROOM = ((-0.75, -0.75, Z1), (0.75, 0.85, Z0))
AIR = ((-0.70, -0.70, -4.72), (0.70, 0.78, -2.92))
CELL = 0.14
C = node.Cone(CA, WIDE, CB, NARROW)


def build():
    g = Group("pma1")
    R = rng(33)
    p = lambda a, z, l=0.0: tuple(C.p([a], [z], l)[0])
    g.add(unique(C.skin(-180, 180, CA, CB, 64, 6, "pma"), "cone", 0.8))
    # Unity's side: white bulkhead, olive frame; you look at it going forward.
    M = Matrix.Translation((0, 0, Z0 - 0.05)) @ euler(0, 180, 0)
    g.add(_end(1.05, WIDE[1]), M=M)
    g.add(node._olive(E), M=M)
    for i in range(4):
        for k in (-1, 0, 1):
            g.add(screw(0.0055), M=M @ euler(0, 0, i * 90) @ place(k * 0.24, E + 0.083, -0.032))
    for z in (-3.42, -4.02):
        x, y, r = C.circle(z)
        g.add(node.hoop(round(float(r), 4), 0.032, 0.034), float(x), float(y), z)
    # Zarya's side: a round steel way through, its seal, its bolts
    D = Matrix.Translation((0, 0, CB))
    d = Group("aft")
    ring = lambda a, b, t, z, mat, deep=None: d.add(prism(circle(a, 64), t, mat, c=0.003, side=False, z=z, holes=[circle(b, 64)], hole_depth=deep or t))
    ring(0.82, R1 + 0.10, 0.02, -0.02, "pma", 0.05)
    ring(R1 + 0.102, R1 + 0.05, 0.02, -0.05, "alu-cast")
    ring(R1 + 0.052, R1 + 0.032, 0.012, -0.052, "seal")
    ring(R1 + 0.036, R1, 0.02, -0.07, "green", 0.16)
    for i in range(16):
        a = i * 22.5 + 11
        d.add(node._bolt(), M=euler(0, 0, a) @ place(R1 + 0.16, 0, 0.0, rz=90, s=0.7))
    d.label("← TO FGB", -0.30, 0.60, M=euler(0, 0, 62) @ place(0, R1 + 0.24, 0.0006), h=0.028, color="#20262b")
    d.label("ФГБ · ЛЮК", 0, 0, M=euler(0, 0, -58) @ place(0, R1 + 0.24, 0.0006), h=0.028, color="#20262b")
    d.label("CAUTION\nKEEP HATCHWAY CLEAR", 0, 0, M=euler(0, 0, 0) @ place(0, R1 + 0.235, 0.0006), style="caution", h=0.011, w=0.17, hh=0.05)
    g.add(d, M=D)
    for a in range(0, 360, 90):
        q = euler(0, 0, a + 45)
        n, t = q.to_3x3() @ Vector((0, 1, 0)), q.to_3x3() @ Vector((1, 0, 0))
        g.handhold(n * (R1 + 0.02) - t * 0.17 + Vector((0, 0, CB - 0.03)), n * (R1 + 0.02) + t * 0.17 + Vector((0, 0, CB - 0.03)), 0.016, -n * 0.7 + Vector((0, 0, 0.7)), "edge")
    bags(g, R)
    lines(g, R, p)
    # one lamp, and what comes in from both ends
    lamp(g, "pma1:lamp", M=C.at(90, -3.72, 0.02), L=0.42, w=0.15, power=6.0, color=(1.0, 0.97, 0.92))
    g.lamp(1.0, 1.0, M=basis((0, 0, Z0 + 0.02), (-1, 0, 0), (0, 1, 0)), power=1.6, color=(1, 0.98, 0.94))
    g.lamp(0.8, 0.8, M=basis((0, 0, Z1 - 0.02), (1, 0, 0), (0, 1, 0)), power=0.8, color=(1, 0.93, 0.8))
    M = Matrix.Translation((0.0, 0.76, Z0 - 0.0605)) @ euler(0, 180, 0)
    g.add(emergency_lamp(), M=M)
    g.lamp(0.105, 0.03, M=M @ place(0, 0, 0.022), power=70, color=(1.0, 0.86, 0.6), layer="emergency")
    g.label("TO NOD 1", 0, 0, M=Matrix.Translation((0.0, 0.70, Z0 - 0.0606)) @ euler(0, 180, 0), h=0.03, color="#20262b")
    for a, z, L in ((60, -3.72, 0.546), (118, -3.72, 0.546)):
        g.add(handrail(L), M=C.at(a, z, 0.02))
        for s in (-1, 1):
            g.add(box(0.06, 0.05, 0.02, "alu-bead", 0.003), M=C.at(a, z, 0.0) @ place(s * (L / 2 - 0.014), 0, 0))
    return g


def bags(g, R):
    """White bags all the way round but overhead and where the lines run, each with its number, bungees across."""
    what = ("FOOD · RUSSIAN", "WATER · CWC-I", "CLOTHING", "TOWELS · WIPES", "ACY CONTAINERS", "TRASH · WET", "LiOH CARTRIDGES", "HYGIENE")
    n = 0
    for z, start, w in ((-3.73, 4, 0.50), (-4.26, -8, 0.40)):
        for i, a in enumerate((start, start - 36, start - 72, start - 144, start - 180) if w > 0.45 else (start, start - 40, start - 80, start - 156)):
            d = (0.20, 0.17, 0.21, 0.18, 0.2)[i] if w > 0.45 else 0.14
            M = C.at(a, z, 0.012) @ euler(0, 0, R.uniform(-3, 3))
            h, seed = 0.44 if w > 0.45 else 0.40, (1, 2, 3)[n % 3]
            g.add(soft.bag(w, h, d, "nomex", seed, tag=f"CTB  10-{R.randint(5100, 5180)}", contents=what[n % 8]), M=M)
            for q in range(R.randint(1, 2)):
                g.add(velcro(0.05, 0.05, "velcro-blue"), M=M @ place(R.uniform(-0.06, 0.06), -0.11 - 0.03 * q, d * 1.02 + 0.002, rx=14))
            for x in (-w * 0.39, w * 0.39):
                g.add(node.hold_down(x, w, h, d, "nomex", seed, lift=0.012, bend=1.0), M=M)
            n += 1


def lines(g, R, p):
    """The red duct, the bundles and the white hose, all in the one gap the bags leave."""
    g.add(duct([(-0.42, -0.43, Z0), (-0.42, -0.43, -3.12), p(-114, -3.4, 0.15), p(-108, -3.75, 0.14), p(-108, -4.1, 0.12), (-0.16, -0.50, -4.40), (-0.12, -0.40, -4.52), (-0.12, -0.40, Z1 - 0.06)], 0.056, "duct", seg=14, pitch=0.026))
    g.add(bundle([p(78, -3.10, 0.05), p(77, -3.2, 0.06), p(76, -3.36, 0.07), p(74, -3.72, 0.05), p(74, -4.1, 0.06), p(75, -4.32, 0.06), p(77, -4.44, 0.055)], 9, 0.028, 60, tie=0.22))
    g.add(bundle([p(103, -3.10, 0.05), p(104, -3.2, 0.055), p(106, -3.36, 0.06), p(105, -3.72, 0.045), p(106, -4.1, 0.05), p(105, -4.32, 0.055), p(103, -4.44, 0.05)], 6, 0.022, 61, mats=("cable-black", "cable-grey", "cable-white", "cable-orange"), tie=0.24))
    g.add(gear.small_box(0.2, 0.15, 0.07, "blue-paint", "RS · USOS DATA LINK", 8, 3), M=C.at(140, -3.74, 0.0) @ euler(0, 0, 90))
    g.add(gear.small_box(0.15, 0.12, 0.06, "grey", "28 V TIE  ARCU", 12, 2), M=C.at(38, -3.72, 0.0) @ euler(0, 0, 90))
    for i, (a, m) in enumerate(((140, "cable-white"), (38, "cable-black"))):
        e = C.at(a, -3.90 if a == 140 else -3.86, 0.03)
        s = Vector(p(104 if a == 140 else 76, -4.05, 0.06))
        t = C.at(a, -4.05, 0.03).translation
        g.add(cable([s, (s + t) / 2 + Vector((0, -0.03, 0)), t, e.translation], 0.0045, m, ends=(False, True), tags=["RS-" + str(41 + i)], seed=8 + i))
        g.add(connector(0.0135), M=C.at(a, -3.90 if a == 140 else -3.86, 0.0))
    # both bundles end in a plate of connectors on either end wall
    for a, z, back in ((78, Z0 - 0.0612, 180), (103, Z0 - 0.0612, 180), (77, CB, 0), (103, CB, 0)):
        c = C.circle(z)
        r = float(c[2]) - 0.055
        o = Vector((c[0] + math.cos(math.radians(a)) * r, c[1] + math.sin(math.radians(a)) * r, z))
        P = Matrix.Translation(o) @ euler(0, back, 0)
        g.add(plate(0.13, 0.075, 0.006, 0.006, "alu-bead"), M=P)
        for k in range(3):
            g.add(connector(0.0135), M=P @ place((k - 1) * 0.04, 0.0, 0.006))
    sheet(node.g_in(g, C.at(150, -4.24, 0.01) @ euler(0, 0, 90)), 0, 0, 0, 0.13, 0.17, 4, "PMA 1 STOWAGE MAP", 5)
