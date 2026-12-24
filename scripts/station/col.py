"""Columbus, the European laboratory: paler and tidier than its neighbours. Ten racks in four bays, a last bay with the muscle machine
and the cone with the feed-through to the platform outside. From x = −9.4 to the hatch to Harmony at x = −2.95, about z = 16.5."""
import math
from mathutils import Matrix, Vector
import col_ends as ends, col_racks as cr
from col_parts import *
from kit import gear, living as lv, node, racks, soft, structure as st
from kit.geo import basis, euler, lathe, place
from kit.parts import *
from kit.scene import Group, rng
from kit.structure import E, FACE, W, corner, wall

X = (-9.4, -8.11, -6.82, -5.53, -4.24, -2.95)   # end bay | four bays of racks, the last with the open hatch under its overhead
Z = 16.5
MID = lambda i: (X[i] + X[i + 1]) / 2
B = 1.29
TEXEL = 0.0055
SIZE = 1792
ROOM = ((X[0], -W, Z - W), (X[-1], W, Z + W))
AIR = ((X[0] + 0.05, -0.98, Z - 0.98), (X[-1] + 0.02, 0.98, Z + 0.98))
CELL = 0.14
on = lambda side, u: wall(side, u, "x", (Z, 0))
at = lambda k, u: corner(k, u, "x", (Z, 0))
FAR = basis((X[0], 0, Z), (0, 0, -1), (0, 1, 0))
HATCH = basis((X[-1], 0, Z), (0, 0, 1), (0, 1, 0))


def build():
    g = Group("col")
    walls(g)
    corners(g)
    end(g)
    hatchway(g)
    lived_in(g)
    points(g)
    return g


# ---------------------------------------------------------------- walls
def walls(g):
    g.add(cr.biolab("col:bio", "COL1A1"), M=on("L", MID(1)))
    g.add(cr.physio("col:epm", "COL1A2"), M=on("L", MID(2)))
    g.add(bags("col:bags", "COL1A3", 5), M=on("L", MID(3)))
    g.add(cr.drawers("col:dr1", "COL1A4"), M=on("L", MID(4)))
    g.add(cr.fluid("col:fsl", "COL1F1"), M=on("R", MID(1)))
    g.add(cr.printer("col:dr2", "COL1F2"), M=on("R", MID(2)))
    g.add(cover_wall("COL1F3"), M=on("R", MID(3)))
    g.add(cr.power("col:pdu", "COL1F4"), M=on("R", MID(4)))
    g.add(cr.systems("col:o1", "COL1O1", 0), M=on("O", MID(1)))
    g.add(cr.systems("col:o3", "COL1O3", 1), M=on("O", MID(3)))
    g.add(dummy("COL1O2", 1), M=on("O", MID(2)))
    # the last bay's overhead, where the hatch leaf lies, and the first one's
    for i, s in ((0, 3), (4, 5)):
        p = Group()
        p.add(plate(B, RH + 0.1, 0.002, 0, "grey", 0), 0, 0, -0.06, res=0.2)
        for k in range(2):
            q = slab(B - 0.24, RH / 2 - 0.006, step=0.4)
            dress(q, rng(s + k), B * 0.7, 0.7, 0.005, 3)
            if k:
                q.label("OVHD CLOSEOUT · 12 FASTENERS", 0, 0.34, 0.0054, h=0.0075)
            p.add(q, 0, (k - 0.5) * RH / 2, -0.006)
        g.add(p, M=on("O", MID(i)))
    # the first bay's walls: the muscle machine's recess, bags under a net
    for side in "LR":
        p = Group("recess")
        p.add(plate(RW, RH + 0.1, 0.002, 0, "white", 0), 0, 0, -0.31, res=0.6)
        for s in (-1, 1):
            p.add(plate(0.32, RH + 0.1, 0.002, 0, "white", 0), s * RW / 2, 0, -0.15, ry=-90 * s, res=0.5)
            p.add(slim_track(1.6), s * (RW / 2 - 0.02), 0, -0.30)
        p.add(lv.sills(), s=1.0)
        g.add(p, M=on(side, MID(0)))
    g.add(ends.muscle("col:mares"), M=on("L", MID(0)))
    g.add(ends.strip_lamp(0.7, 7), M=on("L", MID(0)) @ place(0, RH / 2 - 0.012, -0.10, rx=90))
    k = Group()
    for i, (x, y, w, h, d, m, t, c) in enumerate(((-0.24, 0.52, 0.42, 0.42, 0.24, "nomex", "CTB 1.0  S/N 2204", "MUSCLE LAB PADS"), (0.25, 0.54, 0.42, 0.42, 0.24, "nomex-blue", "", "BLUE · KEEP ABOARD"), (-0.24, 0.05, 0.42, 0.42, 0.24, "nomex", "CTB 1.0  S/N 2210", "RETURN · DRY"), (0.25, 0.07, 0.42, 0.42, 0.24, "nomex", "CTB 1.0  S/N 2219", "BIOLAB SPARES"), (0.0, -0.48, 0.84, 0.50, 0.26, "nomex", "M-02  S/N 0118", "STRUTS · FOAM"))):
        k.add(bag(w, h, d, m, i, tag=t, contents=c), x, y, -0.27 if i < 4 else -0.305, rz=(-2, 1.5, 2, -1, 0.6)[i])
    k.add(soft.net(1.02, 1.5, 0.032, cell=0.11, seed=4, bulge=0.05))
    g.add(k, M=on("R", MID(0)))
    # between the racks
    for j, side in enumerate("LRO"):
        for i in range(6):
            w = 0.236 if 0 < i < 5 else 0.118
            u = X[i] + (0.059 if i == 0 else -0.059 if i == 5 else 0)
            kind = ("panel", "cloth", "wires", "panel", "cloth", "panel")[(i * 2 + j) % 6] if side != "O" else "panel"
            g.add(fill(w, seed=i * 3 + j, kind=kind if w > 0.2 else "panel"), M=on(side, u))
            if side != "O" and 0 < i < 5:
                for y in (-0.36, 0.42) if (i + j) % 2 else (0.02,):
                    g.add(handrail(0.546 if (i + j) % 2 else 1.054), M=on(side, u) @ place(0.0, y, 0.004, rz=90))
    # the deck: wide white panels, long blue rails across them
    for i in range(5):
        g.add(deck(B, i, (2, 1, 2, 2, 2)[i], f"COL1D{i + 1}"), M=on("D", MID(i)))
    for u, y, r, L in ((X[1], 0, 90, 1.054), (MID(2), -0.52, 0, 1.054), (X[3], 0.08, 90, 1.054), (MID(3) + 0.05, 0.50, 0, 0.546), (MID(4), -0.1, 90, 0.546)):
        g.add(handrail(L), M=on("D", u) @ place(0, y, 0.006, rz=r))
    for i in range(5):
        for side in "LROD":
            g.add(lv.dark(1.5, 2.3), M=on(side, MID(i)) @ place(0, 0, -0.60))


def bags(id, code, seed):
    """The stowage rack: soft bags held by two belts, a folder, a net pocket."""
    g = shell(code)
    g.add(lv.sills())
    g.add(plate(IW, RH - 0.05, 0.002, 0, "nomex", 0), 0, 0, -0.24, res=0.25)
    y = 0.79
    for r, row in enumerate((((0.42, 0.25, "nomex", "CTB 0.5  S/N 1033", "CLOTHING · CREW 3"), (0.42, 0.25, "nomex", "CTB 0.5  S/N 1034", "CLOTHING · CREW 5")),
                             ((0.42, 0.42, "nomex", "CTB 1.0  S/N 1147", "BIOLAB CONSUMABLES"), (0.42, 0.42, "nomex", "CTB 1.0  S/N 1212", "TOWELS · WIPES")),
                             ((0.84, 0.50, "nomex", "M-01  S/N 0417", "CARGO · RETURN"),),
                             ((0.42, 0.25, "nomex-blue", "TOOL ROLL 2", "METRIC"), (0.42, 0.25, "nomex", "CTB 0.5  S/N 0981", "CAMERA · LENSES")))):
        h = row[0][1]
        for c, (w, h, m, t, what) in enumerate(row):
            x = 0 if len(row) == 1 else (c - 0.5) * 0.47
            g.add(bag(w, h, 0.24, m, seed + r + c, tag=t, contents=what), x, y - h / 2 - 0.006, -0.235, rz=((r * 7 + c * 5) % 5 - 2) * 0.8)
        y -= h + 0.045
        if r < 3:
            g.add(box(IW, 0.012, 0.22, "alu", 0.001), 0, y + 0.028, -0.236, res=0.3)
    for x in (-0.24, 0.24):
        g.add(unique(strap([(x, 0.79, -0.02), (x + 0.004, 0.60, 0.028), (x, 0.30, 0.036), (x - 0.005, -0.05, 0.034), (x, -0.42, 0.036), (x + 0.003, -0.70, 0.03), (x, -0.79, -0.02)], 0.025, (0, 0, 1), "webbing-blue", 0.0018), "belt", 0.6))
        g.add(clip(), x, -0.20 if x < 0 else 0.13, 0.036)
    return g


def cover_wall(code):
    """An empty rack place behind white cloth, grown into the notice board of the module."""
    g = dummy(code, 0)
    z = 0.014
    sheet(g, -0.28, 0.46, z, 0.14, 0.19, 1.5, "BIOLAB · GLOVE CHANGE", 3)
    sheet(g, -0.11, 0.49, z, 0.14, 0.19, -2, "TRASH PLAN · WEEK 51", 6)
    sheet(g, 0.05, 0.43, z, 0.13, 0.17, 3, "FLUID LAB · RUN 14", 9)
    node.stickers(g, [(0.24 + i * 0.105, 0.62 - (i % 2) * 0.02, z) for i in range(3)], 11)
    node.pin_photo(g, 2, 0.25, 0.40, z, -4)
    node.pin_photo(g, 4, 0.36, 0.42, z, 5)
    g.add(node.pouches(0.50, 0.62, "nomex-blue", 3), -0.20, -0.12, z)
    g.add(tape_roll(), 0.18, 0.12, 0.034, rx=4, ry=12)
    g.add(tape_roll(0.036, 0.05), 0.30, 0.10, 0.032, rx=-3, ry=-8, mats={"tape-grey": "kapton"})
    g.add(soft.zipbag(0.16, 0.2, 1, "QUICK FASTENERS\nQTY 40"), 0.26, -0.12, z, rz=-4)
    g.add(soft.zipbag(0.16, 0.2, 0, "FUSES 5 A\nQTY 12"), 0.36, -0.30, z, rz=6)
    g.add(lv.wipes(), 0.33, -0.52, z, rz=2)
    g.add(coil(0.09, 5, 0.0038, "cable-white", 0), -0.36, -0.58, 0.03)
    g.add(lv.towel(0.22, 0.34, 1), 0.02, -0.46, 0.05, mats={"towel": "fabric-navy"})
    g.add(handrail(0.216, "blue-anod"), 0.02, -0.46, z - 0.008)
    return g


@part
def tape_roll(r=0.052, w=0.048):
    """A roll of tape."""
    return lathe([(r * 0.68, -w / 2), (r, -w / 2), (r, w / 2), (r * 0.68, w / 2), (r * 0.66, w / 2), (r * 0.66, -w / 2)], "tape-grey", 28)


# ---------------------------------------------------------------- corners
def overhead(id, L, seed=0, power=8.0):
    """Overhead corner: the lamp between seat tracks, a supply-air grille, a service panel."""
    R = rng(seed + 13)
    g = Group("corner")
    g.add(plate(L, FACE, 0.003, 0, "white-clean", 0), 0, 0, -0.03, res=0.5)
    for s in (-1, 1):
        g.add(slim_track(round(L, 3)), 0, s * (FACE / 2 - 0.018), -0.001, rz=90)
        g.add(box(L, 0.036, 0.03, "alu", 0.0015), 0, s * (FACE / 2 - 0.018), -0.031)
    x = 0.05 if seed % 2 else -0.05
    lamp(g, f"{id}:lamp", x, 0.035, -0.027, power=power)
    q = -1 if seed % 2 else 1
    g.add(grille(0.24, 0.19, "white-clean", "mesh"), q * (L / 2 - 0.16), 0.03, -0.027)
    p = slab(0.20, 0.19, "white", step=0.3)
    p.add(jack(0.013), -0.055, 0.04, 0.005)
    p.add(lid(0.013), 0.0, 0.04, 0.005)
    p.add(plug(0.013), 0.055, 0.04, 0.005)
    p.label("120 V    28 V    DATA", 0, 0.012, 0.0054, h=0.0048)
    p.label(f"UTILITY {seed + 1}", 0, 0.078, 0.0054, h=0.0062)
    dress(p, R, 0.12, 0.08, 0.005, 1)
    g.add(p, -q * (L / 2 - 0.14), 0.03, -0.027)
    return g


def corners(g):
    for i in range(5):
        u = MID(i)
        for j, k in enumerate(("OL", "OR")):
            g.add(overhead(f"col:{k}{i + 1}", B, i * 2 + j, 9.0), M=at(k, u))
            g.add(strands(B, 5, (i + j) % 2, 0.052, 0.0048), M=at(k, u) @ place(0, -0.098, -0.022, rz=180 if i % 2 else 0))
            g.add(lv.backing(B + 0.004), M=at(k, u))
            if (i, k) not in ((4, "OL"), (0, "OR")):
                g.add(handrail(1.054 if (i + j) % 3 else 0.546), M=at(k, u) @ place(0, -(FACE / 2 - 0.018), 0.0035))
        for j, k in enumerate(("DL", "DR")):
            g.add(corner_open(B, i * 2 + j), M=at(k, u))
            g.add(lv.backing(B + 0.004), M=at(k, u))
    for k, a, b in (("DL", X[0] + 0.12, X[2] - 0.05), ("DL", X[2] + 0.1, X[4] - 0.1), ("DR", X[0] + 0.12, X[1] + 0.2), ("DR", X[1] + 0.45, X[3] + 0.3), ("DR", X[3] + 0.5, X[5] - 0.62)):
        g.add(pipe_rail(round(b - a, 3), 3), M=at(k, (a + b) / 2) @ place(0, FACE / 2 - 0.018, 0.002))
    g.add(pipe_rail(1.3, 3), M=at("DL", X[4] + 0.62) @ place(0, FACE / 2 - 0.018, 0.002))


# ---------------------------------------------------------------- ends
def end(g):
    ends.cone(g, FAR)
    g.add(collar(), M=FAR)
    g.add(collar(), M=HATCH)
    g.add(lv.dark(2.7, 2.7), M=FAR @ place(0, 0, -0.62))
    k = Group()     # at its foot: the mask bag, cloth bags, one full of waste
    k.add(bag(0.42, 0.25, 0.18, "fabric-red", 1, tag="BREATHING MASKS", contents="EMERGENCY · QTY 3"), -0.42, -0.74, 0.02, rz=-3)
    k.add(bag(0.42, 0.25, 0.18, "nomex-blue", 2, tag="CTB 0.5  S/N 0333", contents="MUSCLE LAB BELTS"), 0.10, -0.72, 0.02, rz=4)
    k.add(soft.bungee((-0.72, -0.72, 0.03), (0.42, -0.70, 0.03), 0.19))
    g.add(k, M=FAR)
    g.lamp(0.105, 0.03, M=FAR @ place(0.62, -0.62, 0.025), power=70, color=(1.0, 0.86, 0.6), layer="emergency")
    g.add(emergency_lamp(), M=FAR @ place(0.62, -0.62, 0.003))


def hatchway(g):
    g.add(st.bulkhead("col:stbd", "TO NOD 2", 1), M=HATCH)
    g.control("hatch:n2-col", "door", st.door("hatch:n2-col", "Harmony port"), M=HATCH, motion="slide", range=(0, 1), value=0, label="Harmony port", baked=st.hatch_open(HATCH))
    g.add(lv.dark_ring(2.4), M=HATCH)
    for s in (-1, 1):
        g.add(st.bar_c(1.15), M=Matrix.Translation((X[-1] - 0.62, 0.965, Z + s * (E + 0.02))) @ euler(0, 90, 0) @ euler(0, 0, 180 if s < 0 else 0))
    g.lamp(1.0, 1.0, M=basis((X[-1] + 0.10, 0, Z), (0, 0, 1), (0, 1, 0)), power=0.8, color=(1, 0.95, 0.88))
    # Harmony's fresh-air duct comes through and ends over the first deck panel, tied to the rail
    g.add(duct([(X[-1], -0.445, Z - 0.43), (X[-1] - 0.10, -0.47, Z - 0.44), (X[-1] - 0.26, -0.60, Z - 0.50), (X[-1] - 0.50, -0.75, Z - 0.60), (X[-1] - 0.95, -0.79, Z - 0.70), (X[-1] - 1.5, -0.78, Z - 0.72), (X[-1] - 1.75, -0.70, Z - 0.70)], 0.052, "duct", seg=14, pitch=0.026))
    g.add(duct_collar(0.052), M=basis((X[-1] - 1.75, -0.70, Z - 0.70), (0, 0, 1), (0.95, 0.31, 0)) @ euler(-90, 0, 0))


# ---------------------------------------------------------------- lived in
def lived_in(g):
    worn(g, HATCH @ place(0, 0, 0.0003), [(-0.72, -0.42, 0.10, 0.30, 90, 1), (0.71, -0.36, 0.10, 0.34, 90, 2), (0.30, -0.80, 0.5, 0.12, 0, 4), (-0.42, 0.76, 0.3, 0.10, 0, 3)])
    for u, x, y, r, n in ((MID(4), 0.2, 0.1, 0, 4), (MID(3), -0.2, 0.3, 30, 1), (MID(1), 0.1, -0.3, -20, 2), (MID(0), 0.0, 0.2, 60, 5)):
        worn(g, on("D", u) @ place(0, 0, 0.0042), [(x, y, 0.6, 0.35, r, n)])
    for side, i, y, n in (("L", 1, -0.70, 0), ("L", 2, -0.69, 1), ("R", 1, -0.655, 1), ("R", 2, -0.665, 0), ("R", 4, -0.66, 1)):
        g.add(lint(0.30, 0.10, n), M=on(side, MID(i)) @ place(0.24, y, 0.0065))
    for i in range(5):
        for j, k in enumerate(("OL", "OR")):
            if (i + j) % 2:
                g.add(lint(0.20, 0.15, (i + j) % 3), M=at(k, MID(i)) @ place((-1 if (i * 2 + j) % 2 else 1) * (B / 2 - 0.16), 0.03, -0.0205))
    # two laptops on arms
    seat_laptop(g, "col:laptop:1", "colsys", "PCS 11", (-6.175, 0.10, Z - 0.60), (1, 0, 0), (0, 0.25, -1), at("DL", -5.72) @ place(0, FACE / 2 - 0.02, 0.004), (-5.70, -0.32, Z - 0.70), ((-5.53, 0.62, Z - W + 0.01), (0, 0, 1)), cord="PCS PWR W0733")
    seat_laptop(g, "col:laptop:2", "biolab", "PAYLOAD LT 2", (-7.05, 0.20, Z + 0.63), (-1, 0, 0), (0.1, 0.18, 1), at("DR", -6.75) @ place(0, FACE / 2 - 0.02, 0.004), (-6.72, -0.25, Z + 0.72), ((-6.75, 0.66, Z + W - 0.01), (0, 0, -1)), "Payload laptop", "LT2 PWR W0741", 5)
    N = Vector((0, 0, 1))
    # white cable looms between racks: one shape, turned
    long = loom(Vector((-0.625, 0.05, 0)), Vector((0.625, -0.06, 0)), N, N, 5, 0.11, 72, flags=2)
    for side, u, y, rz, swap in (("L", X[2], -0.40, 0, {}), ("R", X[4], -0.30, 180, {"cable-white": "cable-black"}), ("L", X[4], -0.62, 180, {"cable-blue": "cable-grey"})):
        g.add(long, M=on(side, u) @ place(0, y, 0.035, rz=rz), mats=swap)
    g.add(loom(Vector((0, 0.55, 0)), Vector((0.05, -0.52, 0)), N, N, 6, 0.10, 74, flags=3), M=on("R", X[2]) @ place(0.02, 0, 0.0))
    lv.run(g, lambda u: at("OR", u), -8.0, -4.4, 4, y=0.118, seed=4)
    # cameras: one on an arm at the hatch end, one box camera looking down the module
    c = Group()
    c.add(gear.arm([(0, 0, 0), (0.02, -0.09, 0.07), (0.05, -0.12, 0.14)]))
    c.add(lv.still_camera("zoom", "CAM 5", True, 1), 0.06, -0.12, 0.22, rx=20, ry=-24)
    g.add(c, M=at("OL", X[3]) @ place(0, -(FACE / 2 - 0.018), 0.003))
    g.add(gear.small_box(0.16, 0.11, 0.07, "black", "VIDEO CAM 2", 7, 2), M=on("L", X[1]) @ place(0.0, 0.70, 0.002, rz=2))
    g.add(gear.small_box(0.18, 0.12, 0.07, "alu-cast", "DOSIMETER HUB", 3, 3), M=on("R", X[3]) @ place(0.01, 0.62, 0.002, rz=-1))
    for side, u, x, y, k, nm in (("L", X[3], 0.0, 0.68, "colsys", "COL TABLET"), ("R", X[1], 0.0, 0.60, "proc", "TABLET 21")):
        # clipped to the front of the handrail
        g.add(gear.tablet(k, "black", nm), M=on(side, u) @ place(x, y, 0.094, rz=88))
        g.add(box(0.05, 0.07, 0.05, "plastic-black", 0.002, r=0.006), M=on(side, u) @ place(x, y, 0.046))
    # on the deck and the closeouts
    D = on("D", MID(2))
    g.add(bag(0.42, 0.25, 0.18, "nomex", 2, tag="CTB 0.5  S/N 1190", contents="FOR RETURN"), M=on("D", MID(3)) @ place(-0.25, -0.35, 0.008, rz=7))
    g.add(soft.bungee((-0.52, -0.33, 0.01), (0.03, -0.39, 0.01), 0.19), M=on("D", MID(3)))
    g.add(lv.wipes(), M=on("R", X[4]) @ place(0.0, 0.03, 0.004, rz=4), mats={"wipes-green": "wipes-blue"})
    for side, u, x, y, r, m, z in (("O", MID(2), 0.30, -0.35, 0.09, "cable-white", 0.034), ("L", X[2], 0.0, 0.18, 0.075, "cable-black", 0.03), ("O", MID(0), -0.25, 0.3, 0.1, "cable-blue", 0.02)):
        g.add(coil(0.09, 5, 0.0038, "cable-white", 0), M=on(side, u) @ place(x, y, z, s=r / 0.09), mats={"cable-white": m})
    for i, (x, y) in enumerate(((-0.30, 0.42), (0.02, 0.45))):
        sheet(k := Group(), 0, 0, 0.0004, 0.14, 0.19, (3, -2)[i], ("STOWAGE NOTE · OVHD 2", "PRE-SLEEP CHECKS")[i], 12 + i)
        g.add(k, M=on("O", MID(2)) @ place(x, y, 0.014))
    g.add(node.headset(), M=on("L", X[4]) @ place(0.0, 0.52, 0.004))
    # where the crew's loose things live
    for prop, side, u, x, y, how in (("torch", "R", MID(3), 0.42, 0.12, "velcro"), ("notebook", "R", MID(3), 0.42, -0.05, "velcro"), ("wrench", "L", X[1], 0.0, 0.10, "clip")):
        S = on(side, u) @ place(x, y, 0.014 if side == "R" else 0.002)
        g.stow(prop, how=how, M=S)
        g.add(velcro(0.05, 0.05), M=S)


def points(g):
    g.point("col:eps:0", "eps", "RPCM panel", (MID(4), 0.0, Z + 0.55))
    g.point("col:laptop:1", "laptop", "PCS laptop", (-6.175, 0.16, Z - 0.50))
