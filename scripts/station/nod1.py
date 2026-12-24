"""Unity, the living room: a dining table with food tucked under its straps, the galley, the pantry, salmon-pink walls with the stickers of
everybody who has been here, warm light. The tunnels to all four neighbours belong to it."""
import math
from mathutils import Matrix, Vector
from kit import gear, living as lv, node, racks, soft, structure as st
from kit.geo import basis, euler, place
from kit.parts import *
from kit.scene import Group, rng
from kit.structure import E, FACE, W, corner, wall
from nod3 import renumber

Z = (-2.25, -0.70, 0.70, 2.25)      # galley and table | hatchways | stowage, stickers
AFT, FWD, SIDE = -3.0, 4.15, 2.95   # where the tunnels meet the next cells
TEXEL = 0.0055
SIZE = 2048
ROOM = ((-W, -W, Z[0]), (W, W, Z[-1]))
AIR = ((-0.98, -0.98, AFT + 0.02), (0.98, 0.98, FWD - 0.02))
CELL = 0.14
WARM = (1.0, 0.88, 0.72)
RPCS = [("NOD1 LIGHTS", "rpc:N1RS1:0"), ("GALLEY", "rpc:N1RS1:1"), ("IMV FAN", "rpc:N1RS1:2")]
PANELS = {"LA1A3A": "N1RS1", "LA1A4B": "N1RS2", "LA2A1C": "N1O1A", "LA2B3D": "N1O2A", "LA1B2E": "N1P1C", "LA2B1F": "N1P2C", "MDM LA-": "MDM N1-"}
SALMON = {"white": "salmon", "cream": "salmon", "white-clean": "salmon"}
SHAFT = {"olive": "khaki"}


def build():
    g = Group("nod1")
    kitchen(g)
    hub(g)
    front(g)
    ends(g)
    corners(g)
    lived_in(g)
    points(g)
    return lv.lighter(lv.warm(g, WARM))


def sides(g, i, u0, u1, seed):
    """What is left of a bay beside its rack: narrow walls."""
    w = (u1 - u0 - racks.W) / 2
    for s, side in enumerate("DOLR"):
        for q in (-1, 1):
            g.add(node.closeout(round(w - 0.006, 4), 1.60, seed + s * 2 + q, (0.5, 0.5), "salmon" if side in "LR" else "white", False), M=wall(side, (u0 + u1) / 2 + q * ((u1 - u0) / 2 - w / 2)))


def kitchen(g):
    u = (Z[0] + Z[1]) / 2
    sides(g, 0, Z[0], Z[1], 1)
    g.add(lv.galley("nod1:galley", "NOD1S4"), M=wall("R", u))
    g.add(racks.rack("stowage", "nod1:O4", "NOD1O4", 21, variant="d"), M=wall("O", u))
    g.add(racks.rack("stowage", "nod1:D4", "NOD1D4", 22, variant="a"), M=wall("D", u))
    # the pantry: white cloth with pockets of food
    P = wall("L", u)
    p = Group("pantry")
    p.add(racks.frame("NOD1P4"))
    p.add(plate(racks.IW, racks.H - 0.06, 0.003, 0.004, "white", 0.001), 0, 0, -0.012)
    lv.pantry(p, [(-0.24, 0.46, (0, 1, 8)), (0.27, 0.46, (2, 3, 9)), (-0.27, 0.18, (4, 5, 10)), (0.24, 0.18, (11, 0, 1))], -0.009)
    p.label("PANTRY  ·  TAKE THE OLDEST FIRST", 0, 0.705, -0.0085, h=0.017)
    p.add(lv.bag(0.46, 0.26, 0.20, "nomex", 1, tag="FOOD  B-14", contents="VEGETABLES · SOUPS"), -0.235, -0.14, -0.006, rz=1)
    p.add(lv.bag(0.46, 0.26, 0.20, "nomex", 2, tag="FOOD  B-15", contents="FRUIT · NUTS"), 0.245, -0.145, -0.006, rz=-2)
    p.add(lv.bag(0.94, 0.28, 0.20, "nomex", 3, tag="FOOD  C-02", contents="DRINKS · COFFEE · TEA"), 0.0, -0.455, -0.006, rz=0.6)
    g.add(p, M=P)
    # the table, in the middle of it all
    g.add(lv.table("nod1:table"), M=basis((0.0, -W + 0.004, u - 0.02), (1, 0, 0), (0, 0, -1)))


def hub(g):
    w, M0 = Z[2] - Z[1], lambda s: wall(s, 0.0)
    for side, to, arrow in (("L", "TO NOD 3", "← "), ("R", "TO A/L", "→ "), ("O", "Z1", "↑ "), ("D", "PMM", "↓ ")):
        g.add(node.port(w - 0.004, 1.60, to, arrow=arrow), M=M0(side), mats=SALMON | SHAFT if side in "LR" else SHAFT)
    for side, id, name in (("O", "zenith", "Zenith"), ("D", "nadir", "Nadir")):
        d = Group()
        d.add(st.door(f"nod1:{id}", name), mats={"white": "alu-bead"})
        g.add(d, M=M0(side) @ place(0, 0, -0.10))
        g.add(node.sleeve(0.4, E + 0.012, 0.21, "khaki"), M=M0(side) @ place(0, 0, -0.08), res=0.3)
        g.add(lv.dark(1.9, 2.3), M=M0(side) @ place(0, 0, -0.66)), g.add(lv.dark_ring(2.1), M=M0(side))
    for side, s in (("L", -1), ("R", 1)):
        M = M0(side)
        g.add(lv.dark_ring(1.8), M=M)
        g.add(node.tunnel(SIDE - W - 0.10, 5 + s, 0.62, names=("DECK", "FWD", "OVHD", "AFT") if s < 0 else ("DECK", "AFT", "OVHD", "FWD")), M=M @ place(0, 0, -0.09))
        g.lamp(1.0, 1.0, M=basis((s * (SIDE - 0.02), 0, 0), (0, 0, s), (0, 1, 0)), power=1.4, color=(0.97, 0.98, 1.0))
        a = lambda x, y, z: M @ Vector((x, y, z))
        L = SIDE - W - 0.01
        g.add(bundle([a(-0.44, -0.80, 0.012), a(-0.455, -0.66, 0.035), a(-0.45, -0.49, -0.03), a(-0.44, -0.455, -0.3), a(-0.45, -0.46, -0.9), a(-0.45, -0.46, -L)], 7, 0.024, 50 + s, tie=0.3))
        if s < 0:
            g.add(duct([a(0.46, -0.82, 0.03), a(0.46, -0.70, 0.075), a(0.44, -0.52, 0.01), a(0.425, -0.44, -0.3), a(0.43, -0.445, -0.9), a(0.43, -0.445, -L)], 0.052, "duct-white", seg=14, pitch=0.026))
        # crumpled white cloth round the hatchway's edge
        for q in range(4):
            g.add(st.bumper(0.3, "nomex"), M=M @ euler(0, 0, q * 90) @ place(-0.17, E + 0.06, 0.012))
            g.add(st.bumper(0.3, "nomex"), M=M @ euler(0, 0, q * 90) @ place(0.17, E + 0.06, 0.012))


def front(g):
    u = (Z[2] + Z[3]) / 2
    sides(g, 2, Z[2], Z[3], 5)
    g.add(lv.stuffed("nod1:P2", "NOD1P2", 4), M=wall("L", u))
    g.add(lv.sills(), M=wall("L", u))
    power = racks.rack("power", "nod1:O2", "NOD1O2", 3, rpcs=RPCS)
    g.add(renumber(power, PANELS), M=wall("O", u))
    g.add(racks.rack("stowage", "nod1:D2", "NOD1D2", 23, variant="b"), M=wall("D", u))
    # starboard: the wall of stickers
    P = wall("R", u)
    k = Group("stickers")
    k.add(racks.frame("NOD1S2"))
    k.add(plate(racks.IW, racks.H - 0.06, 0.003, 0.004, "salmon", 0.001), 0, 0, -0.012)
    for x in (-0.24, 0.24):
        for y in (-0.56, -0.19, 0.19, 0.56):
            k.add(quarter(), x, y, -0.009)
    R = rng(8)
    spots = []
    for r in range(4):
        for c in range(6):
            spots.append((-0.40 + c * 0.155 + R.uniform(-0.016, 0.016) + (r % 2) * 0.03, 0.62 - r * 0.165 + R.uniform(-0.014, 0.014), R.uniform(0.046, 0.060)))
    S = Group()
    node.stickers(S, spots, 1)
    for i, (x, y) in enumerate(((-0.36, -0.10), (-0.20, -0.08), (-0.04, -0.11), (0.13, -0.09))):
        node.pin_photo(S, i + 1, x, y, 0.0, R.uniform(-6, 6), 1.05)
    sheet(S, 0.34, -0.10, 0.0004, 0.13, 0.17, 3, "SATURDAY · HOUSEKEEPING", 4)
    S.add(gear.tablet("proc", "blue-paint", "NOD 1 TABLET"), -0.30, -0.36, 0.02, rz=-1.5)
    S.add(node.headset(), 0.03, -0.32, 0.006)
    S.add(soft.zipbag(0.15, 0.19, 1, "CARDS · CHESS SET\nCREW"), 0.27, -0.36, 0.012, rz=5)
    S.add(lv.bag(0.46, 0.24, 0.16, "nomex-blue", 4, tag="CTB 0.5  S/N 0912", contents="GAMES · MUSIC"), 0.0, -0.62, 0.004, rz=1)
    k.add(S, 0, 0, -0.0088)
    g.add(k, M=P)


def ends(g):
    for i in (0, 2):
        for side in "LROD":
            g.add(lv.dark(1.7, 2.3), M=wall(side, (Z[i] + Z[i + 1]) / 2) @ place(0, 0, -0.62))
    """The two conical ends, in salmon."""
    for z, to, s in ((Z[0], "TO PMA 1", 1), (Z[-1], "TO LAB", -1)):
        M = basis((0, 0, z), (s, 0, 0), (0, 1, 0))
        f = Group("end")
        f.add(node.port(2 * W, 2 * W, to, *(("STBD", "PORT") if s < 0 else ("PORT", "STBD"))), mats=SALMON | SHAFT)
        L = (Z[0] - AFT) if s > 0 else (FWD - Z[-1])
        f.add(lv.dark_ring(2.4))
        f.add(node.tunnel(round(L - 0.10, 3), 2 + s, min(0.6, L / 2)), 0, 0, -0.09)
        f.add(gear.smoke_detector(), 0.32, -0.9, 0)
        f.add(gear.audio_unit(f"nod1:{'aft' if s > 0 else 'fwd'}"), -0.34, -0.9, 0.0)
        for q in (-1, 1):
            f.add(handrail(1.054), q * (E + 0.125), 0.0, 0.004, rz=90)
        if s > 0:
            f.add(gear.fire_locker(0.2, 0.46, "nod1:pfe"), -0.90, -0.3, 0)
            f.add(gear.mask_locker(0.2, 0.46, "nod1:pba"), 0.90, -0.3, 0)
            node.stickers(f, [(-0.46 + i * 0.155, 0.80, 0.055) for i in range(7)], 11)
        else:
            f.add(gear.warning_panel("nod1"), 0.56, 0.86, 0.001)
            lt = panel(0.17, 0.1, "white-clean", 0.004, 0.006, screw, 0.15, 0.009)
            lt.label("GENERAL\nLIGHTING", -0.04, 0.026, 0.0044, h=0.0065)
            toggle(lt, "nod1:lights", 0.0, -0.012, 0.004, "General lighting", use="lights")
            toggle(lt, "nod1:lights-emer", 0.045, -0.012, 0.004, "Emergency lighting", guard=True)
            lt.label("ON", 0.0, 0.012, 0.0044, h=0.0045), lt.label("EMER", 0.045, 0.012, 0.0044, h=0.0045)
            f.add(lt, -0.42, 0.87, 0.001)
            node.stickers(f, [(-0.93 + (i % 2) * 0.10, 0.52 - i * 0.12, 0.05) for i in range(8)], 4)
            node.stickers(f, [(0.93 - (i % 2) * 0.10, 0.50 - i * 0.12, 0.05) for i in range(6)], 13)
        f.add(emergency_lamp(), -0.62, 0.87, 0.0)
        f.lamp(0.105, 0.03, -0.62, 0.87, 0.022, power=70, color=(1.0, 0.86, 0.6), layer="emergency")
        g.add(f, M=M)
        if s > 0:
            g.control("hatch:n1-aft", "door", st.door("hatch:n1-aft", "Unity aft"), M=M, motion="slide", range=(0, 1), value=0, label="Unity aft", baked=st.hatch_open(M))
            for q in (-1, 1):
                g.add(st.bar_c(1.15), M=Matrix.Translation((q * (E + 0.02), 0.965, z + 0.62)) @ euler(0, 0, 180 if q > 0 else 0))
    g.lamp(1.0, 1.0, M=basis((0, 0, AFT + 0.02), (1, 0, 0), (0, 1, 0)), power=0.6, color=(1, 0.95, 0.86))
    g.lamp(1.0, 1.0, M=basis((0, 0, FWD - 0.02), (-1, 0, 0), (0, 1, 0)), power=1.2, color=(1, 0.99, 0.97))


def corners(g):
    for i in range(3):
        u, L = (Z[i] + Z[i + 1]) / 2, round(Z[i + 1] - Z[i] - 0.004, 4)
        for k in ("OL", "OR"):
            g.add(node.corner_over(f"nod1:{k}{i + 1}", L, i * 2 + (k == "OR"), 8.0), M=corner(k, u))
        for k in ("DL", "DR"):
            g.add(node.corner_deck(f"nod1:{k}{i + 1}", L, i * 2 + (k == "DR") + 1), M=corner(k, u))
        for k in ("OL", "OR", "DL", "DR"):
            g.add(lv.backing(L + 0.004), M=corner(k, u))
            s = -1 if k[0] == "O" else 1
            g.add(handrail(1.054 if i != 1 else 0.546), M=corner(k, u) @ place(0, s * (FACE / 2 - 0.018), 0.0035))


def lived_in(g):
    R = rng(15)
    # towels over the rail beside the galley, the flags over the table, a music player
    u = (Z[0] + Z[1]) / 2
    for i, (x, m) in enumerate(((-0.34, "towel"), (-0.08, "ru-peach"), (0.2, "wipes-blue"))):
        g.add(lv.towel(0.2, 0.30 + 0.05 * (i % 2), i + 3, m), M=corner("OL", u) @ place(x, -(FACE / 2 - 0.018), 0.066))
    F = Group()
    lv.pennants(F, (-0.86, 0.80, 0), (0.86, 0.80, 0), "WELCOME ABOARD!", 0.05)
    g.add(F, M=Matrix.Translation((0, 0.03, Z[1] + 0.02)) @ euler(0, 180, 0))
    # a laptop on its arm across from the stickers
    at = Vector((-0.60, 0.40, 1.35))
    M = basis(at, (0, 0, -1), (-1, 0.12, 0))
    g.add(gear.laptop("nod1:laptop:3", "msg", "PCS 11"), M=M)
    tray = M @ place(0, 0, -0.0102)
    g.add(gear.tray(), M=tray)
    foot = corner("OL", 1.05) @ place(0, -(FACE / 2 - 0.018), 0.004)
    inv = foot.inverted()
    g.add(gear.arm([(0, 0, 0.02), inv @ Vector((-0.78, 0.60, 1.12)), inv @ (tray @ gear.BALL)]), M=foot)
    k = M @ Vector((-0.175, 0.06, 0.011))
    g.add(cable([k, k + Vector((0, 0.02, 0.08)), (-0.84, 0.56, 1.72), (-0.88, 0.76, 1.80), (-0.87, 0.86, 1.82)], 0.0034, "cable-black", tags=["PCS PWR W0111"], seed=3))
    g.add(gear.small_box(0.2, 0.13, 0.08, "black", "SPEAKER 1", 4, 1), M=corner("OL", 0.42) @ place(0, -0.02, 0.0))
    # a waste bag on the table's corner, wipes and paper on the wall
    g.add(lv.bag(0.26, 0.34, 0.14, "nomex-brown", 6, tag="TRASH", contents="WET · FOOD", web="webbing-black"), M=corner("DL", u + 0.3) @ place(0, 0.04, 0.0, rz=3))
    for i, (x, y, m) in enumerate(((0.0, 0.45, "wipes-green"), (0.0, 0.30, "wipes-blue"))):
        g.add(lv.wipes(m), M=wall("R", Z[0] + 0.125) @ place(x, y, 0.006, rz=90 + R.uniform(-4, 4)))
    g.add(lv.paper_roll(), M=wall("L", Z[1] - 0.125) @ place(0.0, 0.40, 0.0))
    sheet(st_at(g, wall("L", Z[0] + 0.125)), 0.0, 0.42, 0.0044, 0.15, 0.2, 2, "MENU · THIS WEEK", 2)
    sheet(st_at(g, wall("L", Z[0] + 0.125)), 0.0, 0.18, 0.0044, 0.14, 0.18, -2, "WHO TOOK MY HOT SAUCE", 7, lines=6)
    node.pin_photo(st_at(g, wall("R", Z[1] - 0.125)), 3, 0.0, 0.36, 0.0044, 4, 1.1)
    node.pin_photo(st_at(g, wall("R", Z[1] - 0.125)), 0, 0.01, 0.22, 0.0044, -3, 1.1)
    # looms and bags of the forward end
    lv.run(g, lambda u: corner("OL", u), -2.1, 2.1, 3, seed=3)
    lv.run(g, lambda u: corner("OR", u), -2.1, 2.1, 4, seed=4)
    g.add(lv.bag(0.42, 0.25, 0.2, "nomex", 5, tag="CTB 1.0  S/N 1077", contents="HYGIENE · CREW"), M=wall("D", (Z[2] + Z[3]) / 2) @ place(0.25, 0.32, 0.006, rz=3))
    g.add(lv.bag(0.36, 0.22, 0.16, "nomex-blue", 3, tag="IFM TOOLS  1", contents="FASTENERS"), M=wall("D", (Z[2] + Z[3]) / 2) @ place(-0.26, -0.34, 0.006, rz=-4))
    for prop, M in (("pouch", wall("L", Z[1] - 0.125) @ place(0, 0.08, 0.004)), ("bottle", wall("R", Z[1] - 0.125) @ place(0, 0.04, 0.004)), ("spoon", wall("R", Z[0] + 0.125) @ place(0, 0.1, 0.004)), ("torch", wall("L", Z[2] + 0.125) @ place(0, 0.1, 0.004))):
        g.stow(prop, how="velcro", M=M)
        g.add(velcro(0.05, 0.05), M=M)


def st_at(g, M):
    k = Group()
    g.add(k, M=M)
    return k


def points(g):
    g.point("nod1:galley:0", "galley", "Galley", (0, -0.42, -1.475))
    g.point("port:n1-zenith", "port", "Z1 truss", (0, 0.55, 0))
    g.point("port:n1-nadir", "port", "Leonardo PMM", (0, -0.55, 0))
    g.point("nod1:laptop:3", "laptop", "PCS laptop", (-0.2, 0.40, 1.35))
