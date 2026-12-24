"""Tranquility, the untidiest place aboard: oxygen and water made at the far end, the toilet's cabin, the resistive machine on the deck, a
treadmill on the wall, the way down to the Cupola. From its closed port (x = −9.2) to the hatch to Unity (x = −2.95)."""
import math
from mathutils import Matrix, Vector
from kit import gear, living as lv, node, racks, soft, structure as st
from kit.geo import basis, euler, place, strap
from kit.parts import *
from kit.scene import Group, rng
from kit.structure import E, FACE, W, corner, wall

X = (-9.2, -8.0, -6.8, -5.4, -4.2, -2.95)  # water | exercise, toilet | ports | treadmill | hatch
MID = lambda i: (X[i] + X[i + 1]) / 2
HUB = MID(2)
TEXEL = 0.0055
SIZE = 1792
ROOM = ((X[0], -W, -W), (X[-1], W, W))
AIR = ((X[0] + 0.05, -0.98, -0.98), (X[-1] + 0.02, 0.98, 0.98))
CELL = 0.14
# systems.ts: the loads of panel N3A2B, in order.
RPCS = [("NOD3 LIGHTS", "rpc:N3A2B:0"), ("OGS", "rpc:N3A2B:1"), ("WRS", "rpc:N3A2B:2"), ("ARED", "rpc:N3A2B:3")]
on = lambda side, u: wall(side, u, "x")
at = lambda k, u: corner(k, u, "x")


def build():
    g = Group("nod3")
    walls(g)
    machines(g)
    ports(g)
    corners(g)
    hull(g)
    lived_in(g)
    points(g)
    return lv.lighter(g)


def walls(g):
    for side, i, kind, var, seed in (("D", 0, "avionics", "a", 3), ("O", 1, "stowage", "a", 4), ("R", 1, "avionics", "b", 5), ("D", 3, "stowage", "b", 6),
                                     ("O", 3, "avionics", "c", 7), ("L", 3, "soft", "c", 8), ("D", 4, "stowage", "a", 9), ("O", 4, "avionics", "a", 10), ("R", 4, "soft", "c", 11)):
        make = lv.stuffed if kind == "soft" else lambda *a: racks.rack(kind, *a, variant=var)
        g.add(make(f"nod3:{side}{i}", f"NOD3{dict(D='D', O='O', L='F', R='A')[side]}{i + 1}", seed), M=on(side, MID(i)))
    power = renumber(racks.rack("power", "nod3:F5", "NOD3F5", 3, rpcs=RPCS))
    g.add(power, M=on("L", MID(4)))
    g.add(lv.oxygen("nod3:ogs", "NOD3O1", 0), M=on("O", MID(0)))
    g.add(lv.water("nod3:wrs1", "NOD3F1", 0), M=on("L", MID(0)))
    g.add(lv.water("nod3:wrs2", "NOD3A1", 1), M=on("R", MID(0)))
    for i in (0, 1, 3, 4):
        w = X[i + 1] - X[i]
        e = (w - racks.W) / 2
        for s, side in enumerate("DOLR"):
            for q in (-1, 1):
                g.add(st.gap(racks.H, round(e, 4), i * 4 + s, "panel" if e < 0.09 else None), M=on(side, MID(i) + q * (w / 2 - e / 2)))


PANELS = {"LA1A3A": "N3A2B", "LA1A4B": "N3A1A", "LA2A1C": "N3O1A", "LA2B3D": "N3O2A", "LA1B2E": "N3F1C", "LA2B1F": "N3F2C", "MDM LA-": "MDM N3-"}


def renumber(g, words=PANELS):
    """The kit's power rack has Destiny's panel numbers: give it ours."""
    def swap(t):
        for a, b in words.items():
            t = t.replace(a, b)
        return t
    g.labels = [({**s, "t": swap(s["t"])}, M) for s, M in g.labels]
    g.nodes = [(swap(i), c, M, {k: swap(v) if isinstance(v, str) else v for k, v in d.items()}, b) for i, c, M, d, b in g.nodes]
    for child, *_ in g.items:
        if isinstance(child, Group):
            renumber(child, words)
    for n in g.nodes:
        if isinstance(n[1], Group):
            renumber(n[1], words)
    return g


def machines(g):
    for side, i in (("L", 3), ("R", 4), ("R", 1)):
        g.add(lv.sills(), M=on(side, MID(i)))
    # the resistive machine stands on the deck across from the toilet
    g.add(racks.rack("stowage", "nod3:D2", "NOD3D2", 14, variant="b"), M=on("D", MID(1)))
    D = on("D", MID(1))
    z = 1 if (D.to_3x3() @ Vector((0, 1, 0))).z > 0 else -1
    g.add(lv.exerciser("nod3:ared"), M=D @ place(0, z * 0.24, 0.02))
    # the toilet's cabin fills the port wall
    g.add(lv.toilet("nod3:whc", 2), M=on("L", MID(1)) @ place(0, 0, 0))
    # the treadmill hangs on the wall: whoever runs on it stands on the wall
    P = on("R", MID(3))
    g.add(racks.frame("NOD3A4"), M=P)
    g.add(plate(racks.IW, racks.H - 0.06, 0.003, 0.004, "white", 0.001), M=P @ place(0, 0, -0.03))
    g.add(lv.treadmill("nod3:t2"), M=P @ place(0, 0, 0.012))


def ports(g):
    w = X[3] - X[2]
    for side, to, arrow in (("D", "TO CUP", "↓ "), ("L", "BEAM", "← ")):
        g.add(node.port(w - 0.004, 1.60, to, arrow=arrow), M=on(side, HUB), mats={"olive": "khaki"})
    # The Cupola's hatch opens up against the wall behind it, which stays bare for it.
    M = on("D", HUB)
    d = st.door("hatch:n3-cup", "Cupola")
    g.control("hatch:n3-cup", "door", d, M=M, motion="slide", range=(0, 1), value=0, label="Tranquility nadir", baked=OPEN_CUP)
    g.add(node.sleeve(0.06, E + 0.012, 0.21, "khaki"), M=M @ place(0, 0, -0.02), res=0.3)
    g.add(lv.dark_ring(1.6), M=M @ place(0, 0, 0.09))
    # BEAM: shut, with its cautions
    B = on("L", HUB)
    b = Group()
    b.add(st.door("nod3:beam", "BEAM"), mats={"white": "alu-bead"})
    for y, t in ((0.24, "CAUTION\nDELTA PRESSURE\nCHECK GAUGE FIRST"), (-0.30, "CAUTION\nSAMPLE AIR\nBEFORE ENTRY")):
        b.label(t, 0.22 if y > 0 else -0.2, y, 0.035, style="caution", h=0.010, w=0.18, hh=0.075)
    g.add(b, M=B @ place(0, 0, -0.10))
    g.add(node.sleeve(0.4, E + 0.012, 0.21, "khaki"), M=B @ place(0, 0, -0.08), res=0.3)
    for s, side in enumerate("OR"):
        g.add(node.closeout(w - 0.006, 1.60, s + 4, (0.38, 0.62) if side == "O" else (0.5, 0.5)), M=on(side, HUB))
    # the far end: a port with nothing on it
    P = basis((X[0], 0, 0), (0, 0, -1), (0, 1, 0))
    f = Group("port end")
    f.add(node.port(2 * W, 2 * W, "PORT CBM", "", ""), mats={"olive": "khaki"})
    q = Group()
    q.add(st.door("nod3:port", "Port"), mats={"white": "alu-bead"})
    f.add(q, 0, 0, -0.10)
    f.add(node.sleeve(0.4, E + 0.012, 0.21, "khaki"), 0, 0, -0.08, res=0.3)
    f.add(lv.dark_ring(2.5))
    # nobody goes there, so it is where the bags are
    f.add(lv.bag(0.50, 0.42, 0.24, "nomex", 5, tag="CTB 2.0  S/N 1204", contents="CLOTHING · 3 CREW", web="webbing"), -0.21, -0.24, 0.02, rz=3)
    f.add(lv.bag(0.42, 0.25, 0.2, "nomex", 6, tag="CTB 1.0  S/N 1311", contents="WHC CONSUMABLES"), 0.27, -0.33, 0.02, rz=-4)
    f.add(soft.net(1.02, 0.72, 0.18, seed=3, bulge=0.10), 0.0, -0.24, 0.02)
    f.add(gear.fire_locker(0.2, 0.46, "nod3:pfe"), -0.88, -0.1, 0)
    f.add(gear.mask_locker(0.2, 0.46, "nod3:pba"), 0.88, -0.1, 0)
    f.add(gear.smoke_detector(), 0.4, 0.9, 0)
    g.add(f, M=P)
    # and the end with the hatch to Unity
    U = basis((X[-1], 0, 0), (0, 0, 1), (0, 1, 0))
    g.add(st.bulkhead("nod3:stbd", "TO NOD 1", 1), M=U, mats={"blue-paint": "khaki"})
    g.control("hatch:n1-n3", "door", st.door("hatch:n1-n3", "Unity port"), M=U, motion="slide", range=(0, 1), value=0, label="Unity port", baked=st.hatch_open(U))
    for s in (-1, 1):
        g.add(st.bar_c(1.15), M=Matrix.Translation((X[-1] - 0.62, 0.965, s * (E + 0.02))) @ euler(0, 90, 0) @ euler(0, 0, 180 if s < 0 else 0))
    g.lamp(1.0, 1.0, M=basis((X[-1] + 0.10, 0, 0), (0, 0, 1), (0, 1, 0)), power=0.8, color=(1, 0.95, 0.88))
    # earthshine that finds its way up from the Cupola
    g.lamp(0.9, 0.9, M=basis((HUB, -1.13, 0), (1, 0, 0), (0, 0, -1)), power=0.9, color=(0.7, 0.85, 1.0), layer="day")


# Flat against the forward wall, its inner face to the room.
OPEN_CUP = basis(Vector((HUB, -0.42, W - 0.16)), (1, 0, 0), (0, 1, 0)) @ euler(0, 180, 0)


def corners(g):
    for i in range(5):
        u, L = MID(i), round(X[i + 1] - X[i] - 0.004, 4)
        for k in ("OL", "OR"):
            if i in (0, 2, 4):
                g.add(node.corner_over(f"nod3:{k}{i + 1}", L, i * 2 + (k == "OR"), 8.0), M=at(k, u))
            else:
                g.add(st.standoff_over(f"nod3:{k}{i + 1}", L, i * 2 + (k == "OR"), power=8.0), M=at(k, u))
        for k in ("DL", "DR"):
            if i in (0, 1, 3):
                g.add(st.standoff_deck(f"nod3:{k}{i + 1}", L, i * 2 + (k == "DR")), M=at(k, u))
            else:
                g.add(node.corner_deck(f"nod3:{k}{i + 1}", L, i * 2 + (k == "DR")), M=at(k, u))
        for k in ("OL", "OR", "DL", "DR"):
            g.add(lv.backing(L + 0.004), M=at(k, u))
            if k == "OL" and i == 1:
                continue
            s = -1 if k[0] == "O" else 1
            g.add(handrail(1.054 if i != 2 else 0.546), M=at(k, u) @ place(0, s * (FACE / 2 - 0.018), 0.0035))


def hull(g):
    g.add(lv.dark(2.7, 2.7), M=basis((X[0] - 0.42, 0, 0), (0, 0, -1), (0, 1, 0)))
    for i in range(5):
        for side in "LRO" if i == 2 else "LROD":
            g.add(lv.dark(1.5, 2.3), M=on(side, MID(i)) @ place(0, 0, -0.62))


def lived_in(g):
    R = rng(33)
    # the big black vacuum hose and the yellow-tied grey one from the toilet run the length of the deck corner
    pts = lambda f, a, b, n: [f(a + (b - a) * k / n, k) for k in range(n + 1)]
    g.add(cable(pts(lambda x, k: (x, -0.80 + R.uniform(-0.02, 0.03), 0.80 + R.uniform(-0.03, 0.03)), -8.9, -6.85, 7) + [(-6.72, -0.86, 0.76), (-6.68, -0.98, 0.70)], 0.021, "cable-black", 12, res=0.6))
    g.add(cable([(-8.3, -0.1, -0.98), (-8.2, -0.25, -0.86), (-8.05, -0.55, -0.80), (-7.98, -0.78, -0.78), (-7.6, -0.80, -0.50), (-7.0, -0.82, -0.52), (-6.75, -0.80, -0.78), (-5.6, -0.79, -0.80), (-5.35, -0.80, -0.79), (-4.9, -0.80, -0.80), (-4.75, -0.9, -0.84)], 0.017, "hose-tan", 12, res=0.6))
    # cables along both overhead corners, looms across the walls
    lv.run(g, lambda u: at("OR", u), -9.05, -4.5, 5, seed=1)
    lv.run(g, lambda u: at("OL", u), -6.7, -3.1, 5, seed=2)
    N = Vector((0, 0, 1))
    g.add(loom(Vector((-8.03, 0.2, -W)), Vector((-8.03, -0.6, -W)), N, N, 4, 0.13, 61, flags=2))
    long = loom(Vector((-0.625, 0.05, 0)), Vector((0.625, -0.06, 0)), N, N, 5, 0.13, 62, flags=2)     # one shape, turned: cables are heavy to download
    for side, u, y, rz, swap in (("R", MID(1), 0.50, 0, {}), ("R", HUB, 0.60, 180, {"cable-white": "cable-black"}), ("L", MID(3), 0.52, 0, {"cable-blue": "cable-grey"}), ("R", MID(4), 0.56, 180, {}), ("O", MID(1), -0.55, 0, {"cable-white": "cable-grey"})):
        g.add(long, M=on(side, u) @ place(0, y, 0, rz=rz), mats=swap)
    # air ducts: one out of the Cupola's hatchway, one along the overhead
    g.add(duct([(-5.76, -2.02, 0.40), (-5.68, -1.82, 0.43), (-5.62, -1.45, 0.43), (-5.60, -1.1, 0.43), (-5.52, -0.90, 0.48), (-5.40, -0.78, 0.66), (-5.1, -0.74, 0.76), (-4.6, -0.74, 0.77), (-4.3, -0.78, 0.78), (-4.2, -0.9, 0.86)], 0.055, "duct-cloth", seg=12, pitch=0.036))
    # a laptop on its arm, where the old one was
    p = Vector((-4.0, 0.36, 0.62))
    M = basis(p, (-1, 0, 0), (0, 0.12, 1))
    g.add(gear.laptop("nod3:laptop:6", "eclss", "PCS 9"), M=M)
    tray = M @ place(0, 0, -0.0102)
    g.add(gear.tray(), M=tray)
    foot = at("DR", -3.8) @ place(0, FACE / 2 - 0.02, 0.004)
    inv = foot.inverted()
    g.add(gear.arm([(0, 0, 0.02), inv @ Vector((-3.7, -0.22, 0.80)), inv @ (tray @ gear.BALL)]), M=foot)
    k = M @ Vector((-0.175, 0.06, 0.011))
    g.add(cable([k, k + Vector((0.09, 0.02, 0)), (-3.6, 0.42, 0.86), (-3.45, 0.66, 0.92), (-3.4, 0.80, 0.84)], 0.0034, "cable-black", tags=["PCS PWR W0909"], seed=3))
    # the wall across from BEAM, where the Cupola's hatch leans below: notes, tablet, towels on a rail
    P = on("R", HUB)
    k = Group()
    k.add(gear.tablet("proc", "blue-paint", "NOD 3 TABLET"), -0.36, 0.52, 0.02, rz=-2)
    sheet(k, -0.12, 0.60, 0.0044, 0.13, 0.17, 2, "EXERCISE SCHEDULE", 3)
    sheet(k, 0.04, 0.55, 0.0044, 0.13, 0.17, -3, "TANK SWAP · CUE CARD", 5)
    k.add(handrail(0.546), 0.36, 0.62, 0.004)
    for i, (x, m) in enumerate(((0.24, "towel"), (0.44, "fabric-navy"))):
        k.add(lv.towel(0.22, 0.34, 1), M=place(x, 0.62, 0.066), mats={"towel": m})
    k.add(soft.zipbag(0.15, 0.19, 2, "WIPES · DRY\nLOT 2231"), 0.60, 0.42, 0.012, rz=4)
    g.add(k, M=P)
    # clothes and shoes by the machines, bags where there is room
    lv.shoes(k2 := Group(), 0, 0, 0, 12, ("fabric-navy", "plastic-white"))
    g.add(k2, M=on("R", MID(1)) @ place(0.10, 0.20, 0.004))
    g.add(soft.bungee((-0.05, 0.13, 0.05), (0.26, 0.19, 0.05), 0.05), M=on("R", MID(1)))
    g.add(lv.towel(0.22, 0.34, 1), M=at("OR", MID(1)) @ place(0.18, -(FACE / 2 - 0.018), 0.066, s=1.2))
    g.add(lv.towel(0.22, 0.34, 1), M=at("OR", MID(1)) @ place(-0.22, -(FACE / 2 - 0.018), 0.066, ry=180, s=1.2), mats={"towel": "fabric-red"})
    for side, u, x, y, w, h, d, mt, tag, what, seed in (("O", 3, -0.22, 0.36, 0.42, 0.25, 0.2, "nomex", "CTB 1.0  S/N 1188", "TOWELS · CREW", 1), ("R", 1, -0.26, -0.44, 0.42, 0.25, 0.2, "nomex", "CTB 1.0  S/N 1190", "URINE FILTERS", 2),
                                                       ("D", 4, 0.2, -0.3, 0.42, 0.25, 0.2, "nomex", "CTB 1.0  S/N 1212", "TRASH · WET", 3), ("O", 1, 0.2, -0.35, 0.36, 0.22, 0.16, "nomex-blue", "IFM TOOLS  4", "ARED BELTS", 4)):
        g.add(lv.bag(w, h, d, mt, seed, tag=tag, contents=what), M=on(side, MID(u)) @ place(x, y, 0.006, rz=R.uniform(-5, 5)))
    for i, (side, u, x, y, m) in enumerate((("R", 1, 0.42, 0.42, "wipes-green"), ("R", 1, 0.42, 0.28, "wipes-blue"), ("R", 4, -0.2, 0.60, "wipes-green"))):
        S = on(side, MID(u))
        g.add(lv.wipes(), M=S @ place(x, y, 0.006, rz=R.uniform(-6, 6)), mats={"wipes-green": m})
    for i, (side, u, x, y, r, m) in enumerate((("R", 1, -0.40, 0.30, 0.09, "cable-white"), ("O", 3, 0.36, -0.2, 0.08, "cable-black"), ("R", 2, -0.52, 0.2, 0.10, "cable-orange"), ("L", 4, 0.48, -0.55, 0.085, "cable-blue"))):
        g.add(coil(0.09, 5, 0.0038, "cable-white", i % 2), M=on(side, MID(u)) @ place(x, y, 0.02, s=r / 0.09), mats={"cable-white": m})
    g.add(gear.small_box(0.18, 0.12, 0.07, "black", "VIBRATION ISO CTRL", 2), M=at("OR", MID(3) + 0.3) @ place(0, -0.03, 0.0))
    g.add(gear.small_box(0.16, 0.2, 0.09, "blue-paint", "HEART RATE RCVR", 9, 3), M=on("R", X[2] + 0.12) @ place(0.0, 0.1, 0.0))
    for prop, side, u, x, y, how in (("torch", "R", HUB, -0.52, 0.34, "velcro"), ("bottle", "R", HUB, 0.20, 0.34, "velcro"), ("wrench", "R", MID(1), -0.16, 0.12, "clip"), ("notebook", "R", HUB, 0.14, 0.26, "velcro")):
        S = on(side, u)
        g.stow(prop, how=how, M=S @ place(x, y, 0.004))
        g.add(velcro(0.05, 0.05), M=S @ place(x, y, 0.004))


def points(g):
    g.point("nod3:ogs:0", "ogs", "Oxygen generator", (-8.6, 0.5, 0))
    g.point("nod3:ared:1", "ared", "ARED · exercise", (-7.4, -0.5, 0.15))
    g.point("nod3:whc:2", "whc", "Toilet (WHC)", (-7.4, 0, -0.45))
    g.point("nod3:eps:3", "eps", "RPCM panel", (-3.575, 0, -0.5))
    g.point("port:n3-port", "port", "Port CBM · empty", (-8.7, 0, 0))
    g.point("port:n3-beam", "port", "BEAM", (-6.1, 0, -0.55))
    g.point("nod3:laptop:6", "laptop", "PCS laptop", (-4.0, 0.34, 0.2))
