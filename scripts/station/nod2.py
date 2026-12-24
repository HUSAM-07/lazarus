"""Harmony. From Destiny (z = 13.45) forward: systems, the four crew quarters, the hub with its four radial hatchways, stowage, and the hatch to
the docking adapter with the crews' stickers round it. The tunnels to Columbus, Kibo and the adapter belong to it as well.
The ids of what the station's systems use are the old ones."""
import math
from mathutils import Matrix, Vector
from kit import gear, node, racks, soft, structure as st
from kit.geo import basis, box, euler, place, strap
from kit.parts import *
from kit.scene import Group, rng
from kit.structure import E, FACE, W, corner, wall

Z = (13.45, 14.625, 15.8, 17.2, 18.375, 19.55)  # systems | quarters | hub | stowage | hatch
HUB = 16.5
FWD, SIDE = 20.65, 2.95                         # where the tunnels meet the next cells
TEXEL = 0.0055
SIZE = 2048
ROOM = ((-W, -W, Z[0]), (W, W, Z[-1]))
AIR = ((-0.98, -0.98, 13.5), (0.98, 0.98, 20.6))
CELL = 0.14
# systems.ts: the loads of panel N2D1B, in order.
RPCS = [("NOD2 LIGHTS", "rpc:N2D1B:0"), ("CREW QTRS", "rpc:N2D1B:1"), ("IMV FAN", "rpc:N2D1B:2")]
# What runs on through the forward hatchway into the adapter: pma2.py takes these up at the same places.
HOSE, WIRES = (-0.435, -0.435), (0.445, -0.43)


def build():
    g = Group("nod2")
    systems(g)
    booths(g)
    hub(g)
    stowage(g)
    front(g)
    corners(g)
    lived_in(g)
    points(g)
    return g


def rename(g, words):
    """The kit's power rack has Destiny's panel numbers: give it Harmony's."""
    def swap(t):
        for a, b in words.items():
            t = t.replace(a, b)
        return t
    g.labels = [({**s, "t": swap(s["t"])}, M) for s, M in g.labels]
    g.nodes = [(swap(i), c, M, {k: swap(v) if isinstance(v, str) else v for k, v in d.items()}, b) for i, c, M, d, b in g.nodes]
    for child, *_ in g.items:
        if isinstance(child, Group):
            rename(child, words)
    for n in g.nodes:
        if isinstance(n[1], Group):
            rename(n[1], words)
    return g


def systems(g):
    u = (Z[0] + Z[1]) / 2
    power = rename(racks.rack("power", "nod2:S1", "NOD2S1", 3, rpcs=RPCS), {"LA1A3A": "N2D1B", "LA1A4B": "N2D2B", "LA2A1C": "N2O1A", "LA2B3D": "N2O2A", "LA1B2E": "N2P1C", "LA2B1F": "N2P2C", "MDM LA-": "MDM N2-"})
    g.add(power, M=wall("R", u))
    g.add(racks.rack("avionics", "nod2:P1", "NOD2P1", 9, variant="a"), M=wall("L", u))
    g.add(racks.rack("stowage", "nod2:D1", "NOD2D1", 5, variant="a"), M=wall("D", u))
    g.add(racks.rack("stowage", "nod2:O1", "NOD2O1", 6, variant="b"), M=wall("O", u))
    for s, side in enumerate("DOLR"):
        for z in (Z[0] + 0.03, Z[1] - 0.03):
            g.add(node.strip(racks.H, 0.06), M=wall(side, z))
    for side in "DOLR":
        g.add(node.shroud(Z[1] - Z[0], racks.H), M=wall(side, u))
    g.add(st.bulkhead("nod2:aft", "TO LAB", 0), M=basis((0, 0, Z[0]), (1, 0, 0), (0, 1, 0)))
    # Behind the end wall's edge, where it stops short of the racks' tracks: one could see out into space.
    for r in range(0, 360, 90):
        g.add(box(2 * W + 0.3, 0.2, 0.01, "alu", 0), M=basis((0, 0, Z[0]), (1, 0, 0), (0, 1, 0)) @ euler(0, 0, r) @ place(0, W + 0.05, -0.014), res=0.3)


def booths(g):
    u = (Z[1] + Z[2]) / 2
    for n, (side, name, seed, doors, page) in enumerate((("D", "OKAFOR", 0, (0, 28), None), ("O", "LINDQVIST", 1, (150, 0), None), ("L", "REYES", 2, (150, 150), "proc"), ("R", "HADDAD", 3, (96, 150), "plot"))):
        M = wall(side, u)
        g.add(node.quarters(f"nod2:cq{side}", name, seed, doors, page, f"NOD2{dict(D='D', O='O', L='P', R='S')[side]}5"), M=M)
        g.point(f"nod2:cq:{n + 1}", "cq", "Crew quarters", M @ Vector((0, 0, 0.5)))


def hub(g):
    w = Z[3] - Z[2]
    for side, to, arrow, l, r in (("L", "TO COL", "← ", "", ""), ("R", "TO JPM", "→ ", "", ""), ("O", "PMA 3", "↑ ", "PORT", "STBD"), ("D", "CARGO", "↓ ", "STBD", "PORT")):
        M = wall(side, HUB)
        g.add(node.port(w - 0.004, 1.60, to, arrow=arrow), M=M)
    # Closed: the crew ship above, the cargo ship below.
    for side, id, name in (("O", "zenith", "Zenith"), ("D", "nadir", "Nadir")):
        d = Group()
        d.add(st.door(f"nod2:{id}", name), mats={"white": "alu-bead"})
        g.add(d, M=wall(side, HUB) @ place(0, 0, -0.10))
        g.add(node.sleeve(0.4, E + 0.012, 0.21, "olive"), M=wall(side, HUB) @ place(0, 0, -0.08), res=0.3)
    # Open: a lined tunnel to each laboratory, their light at its end.
    L = SIDE - W
    for side, s, lab in (("L", -1, "COL"), ("R", 1, "JPM")):
        M = wall(side, HUB)
        g.add(node.tunnel(L - 0.09, 3 + s, 0.62, names=("DECK", "FWD", "OVHD", "AFT") if s < 0 else ("DECK", "AFT", "OVHD", "FWD")), M=M @ place(0, 0, -0.09))
        g.lamp(1.0, 1.0, M=basis((s * SIDE, 0, HUB), (0, 0, s), (0, 1, 0)), power=1.5, color=(0.96, 0.98, 1.0))
        # what a laboratory needs passes along the edges of its hatchway
        a = lambda x, y, z: M @ Vector((x, y, z))
        g.add(bundle([a(-0.44, -0.80, 0.012), a(-0.455, -0.66, 0.035), a(-0.45, -0.49, -0.03), a(-0.44, -0.455, -0.3), a(-0.45, -0.46, -0.9), a(-0.44, -0.47, -1.45), a(-0.36, -0.505, -1.60)], 7, 0.024, 40 + s, tie=0.3))
        g.add(gear.small_box(0.16, 0.24, 0.07, "blue-paint", f"{lab} · FEEDTHROUGH", 14 + s, 2), M=M @ place(-0.27, -E - 0.006, -1.60) @ euler(-90, 0, 0))
        g.add(duct([a(0.46, -0.82, 0.03), a(0.46, -0.70, 0.075), a(0.44, -0.52, 0.01), a(0.425, -0.44, -0.3), a(0.43, -0.445, -0.9), a(0.43, -0.445, -L)], 0.052, "duct" if s < 0 else "duct-white", seg=14, pitch=0.026), M=Matrix.Identity(4))


def stowage(g):
    u = (Z[3] + Z[4]) / 2
    g.add(racks.rack("soft", "nod2:P3", "NOD2P3", 2, variant="c"), M=wall("L", u))
    g.add(racks.rack("stowage", "nod2:S3", "NOD2S3", 8, variant="b"), M=wall("R", u))
    g.add(racks.rack("stowage", "nod2:D3", "NOD2D3", 11, variant="d"), M=wall("D", u))
    g.add(racks.rack("stowage", "nod2:O3", "NOD2O3", 12, variant="a"), M=wall("O", u))
    for s, side in enumerate("DOLR"):
        for z in (Z[3] + 0.03, Z[4] - 0.03):
            g.add(node.strip(racks.H, 0.06), M=wall(side, z))
    for side in "DOLR":
        g.add(node.shroud(Z[4] - Z[3], racks.H), M=wall(side, u))
    u = (Z[4] + Z[5]) / 2
    for s, side in enumerate("DOLR"):
        g.add(node.closeout(Z[5] - Z[4] - 0.006, 1.60, s, (0.38, 0.62) if side in "LR" else (0.5, 0.5), vent=side != "L"), M=wall(side, u))


def front(g):
    """The forward end: everybody who comes aboard passes here."""
    M = basis((0, 0, Z[5]), (-1, 0, 0), (0, 1, 0))
    f = Group("front")
    f.add(node.port(2 * W, 2 * W, "TO PMA 2", "STBD", "PORT"))
    f.add(node.tunnel(FWD - Z[5] - 0.09, 1, 0.55), 0, 0, -0.09)
    f.label("OVHD", -0.18, E + 0.2, 0.0005, style="tag", h=0.026)
    for s in (-1, 1):
        f.add(handrail(1.054), s * (E + 0.125), 0.0, 0.004, rz=90)
    f.add(handrail(0.546), 0.0, -E - 0.115, 0.004)
    f.add(gear.fire_locker(0.2, 0.46, "nod2:pfe"), -0.90, -0.3, 0)
    f.add(gear.mask_locker(0.2, 0.46, "nod2:pba"), 0.90, -0.3, 0)
    f.add(gear.warning_panel("nod2"), 0.56, 0.86, 0.001)
    lt = panel(0.17, 0.1, "white-clean", 0.004, 0.006, screw, 0.15, 0.009)
    lt.label("GENERAL\nLIGHTING", -0.04, 0.026, 0.0044, h=0.0065)
    toggle(lt, "nod2:lights", 0.0, -0.012, 0.004, "General lighting", use="lights")
    toggle(lt, "nod2:lights-emer", 0.045, -0.012, 0.004, "Emergency lighting", guard=True)
    lt.label("ON", 0.0, 0.012, 0.0044, h=0.0045)
    lt.label("EMER", 0.045, 0.012, 0.0044, h=0.0045)
    f.add(lt, -0.42, 0.87, 0.001)
    f.add(emergency_lamp(), -0.62, 0.87, 0.0)
    f.lamp(0.105, 0.03, -0.62, 0.87, 0.022, power=70, color=(1.0, 0.86, 0.6), layer="emergency")
    f.label("EMERGENCY EGRESS", -0.62, 0.835, 0.0005, h=0.0075, color="#a01810")
    f.add(gear.smoke_detector(), 0.32, -0.9, 0)
    f.add(gear.audio_unit("nod2"), -0.3, -0.9, 0.0)
    # The stickers of the crews that have been here run up both sides of the hatchway …
    node.stickers(f, [(0.885, 0.05, 0.052), (0.955, 0.19, 0.045), (0.85, 0.215, 0.05), (0.925, 0.345, 0.055), (0.83, 0.40, 0.042), (0.90, 0.50, 0.05)], 0)
    node.stickers(f, [(-0.88, 0.06, 0.05), (-0.95, 0.20, 0.048), (-0.845, 0.24, 0.044), (-0.92, 0.36, 0.05), (-0.86, 0.50, 0.052)], 9)
    g.add(f, M=M)
    g.control("hatch:n2-fwd", "door", st.door("hatch:n2-fwd", "Harmony forward"), M=M, motion="slide", range=(0, 1), value=0, label="Harmony forward", baked=st.hatch_open(M))
    for s in (-1, 1):
        g.add(st.bar_c(1.15), M=Matrix.Translation((s * (E + 0.02), 0.965, Z[5] - 0.62)) @ euler(0, 0, 180 if s > 0 else 0) @ euler(0, 0, 0))
    g.lamp(1.0, 1.0, M=basis((0, 0, FWD), (-1, 0, 0), (0, 1, 0)), power=0.35, color=(0.86, 0.94, 1.0))
    g.lamp(1.0, 1.0, M=basis((0, 0, Z[0] - 0.02), (1, 0, 0), (0, 1, 0)), power=0.75, color=(1, 0.98, 0.94))


def corners(g):
    for i in range(5):
        u, L = (Z[i] + Z[i + 1]) / 2, round(Z[i + 1] - Z[i] - 0.004, 4)
        for k in ("OL", "OR"):
            g.add(node.corner_over(f"nod2:{k}{i + 1}", L, i * 2 + (k == "OR"), 8.0 if i != 1 else 5.5), M=corner(k, u))
        for k in ("DL", "DR"):
            g.add(node.corner_deck(f"nod2:{k}{i + 1}", L, i * 2 + (k == "DR")), M=corner(k, u))
        if i == 1:
            continue
        for k in ("OL", "OR", "DL", "DR"):
            s = -1 if k[0] == "O" else 1
            g.add(handrail(1.054 if i != 2 else 0.546), M=corner(k, u) @ place(0, s * (FACE / 2 - 0.018), 0.0035))


def lived_in(g):
    R = rng(5)
    # A laptop on its arm, where the old one was.
    at = Vector((-0.62, 0.36, 14.1))
    M = basis(at, (0, 0, -1), (-1, 0.12, 0))
    g.add(gear.laptop("nod2:laptop:7", "atu", "PCS 7"), M=M)
    tray = M @ place(0, 0, -0.0102)
    g.add(gear.tray(), M=tray)
    foot = corner("DL", 14.3) @ place(0, FACE / 2 - 0.02, 0.004)
    inv = foot.inverted()
    g.add(gear.arm([(0, 0, 0.02), inv @ Vector((-0.80, -0.22, 14.4)), inv @ (tray @ gear.BALL)]), M=foot)
    # The sticker wall, port side, before the hatchway.
    P = wall("L", (Z[4] + Z[5]) / 2)
    s = Group()
    spots = []
    for r in range(3):
        for c in range(6):
            spots.append((-0.44 + c * 0.17 + R.uniform(-0.024, 0.024) + (r % 2) * 0.04, 0.625 - r * 0.195 + R.uniform(-0.03, 0.03), R.choice((0.044, 0.05, 0.058, 0.066, 0.072))))
    node.stickers(s, spots, 3)
    s.label("THEY PASSED THIS WAY", 0.0, 0.735, 0.0005, h=0.018)
    for i, (x, y) in enumerate(((-0.38, 0.06), (-0.22, 0.08), (-0.06, 0.05))):
        node.pin_photo(s, i, x, y, 0.0, R.uniform(-6, 6), 1.05)
    sheet(s, 0.17, 0.04, 0.0004, 0.13, 0.17, -2, "VISITING VEHICLES", 4)
    sheet(s, 0.35, 0.03, 0.0004, 0.13, 0.17, 3, "HATCH OPS · CUE CARD", 7)
    s.add(soft.bag(0.46, 0.26, 0.22, "nomex", 1, tag="CTB 1.0  S/N 1035", contents="CREW PROVISIONS"), -0.24, -0.38, 0.006, rz=2)
    s.add(soft.bag(0.40, 0.24, 0.18, "nomex", 2, tag="CTB 0.5  S/N 1053", contents="TRASH · DRY"), 0.27, -0.40, 0.006, rz=-3)
    g.add(s, M=P)
    # Starboard, opposite: tools, headsets, a tablet, the visitors' cards.
    S = Group()
    S.add(node.pouches(0.52, 0.66, "nomex-blue", 1), -0.24, 0.26, 0.002)
    S.add(gear.tablet("proc", "blue-paint", "NOD 2 TABLET"), 0.28, 0.40, 0.02, rz=1.5)
    S.add(node.headset(), 0.28, 0.14, 0.004)
    S.add(velcro(0.05, 0.05, "velcro"), 0.44, 0.15, 0.0)
    for i, (x, t) in enumerate(((0.18, "HARDWARE KIT\nP/N 97M55830"), (0.36, "FUSES 5 A · 10 A"))):
        S.add(soft.zipbag(0.15, 0.19, i, t), x, -0.10, 0.012, rz=R.uniform(-6, 6))
    S.add(soft.bag(0.46, 0.26, 0.22, "nomex", 3, tag="CTB 1.0  S/N 1141", contents="DOCKING · CLOSEOUT"), 0.05, -0.50, 0.006, rz=1)
    g.add(S, M=wall("R", (Z[4] + Z[5]) / 2))
    # Deck: foot rails, and a white bag in the corner by the hatchway.
    for z in (Z[4], Z[1] - 0.02):
        for x in (-0.36, 0.36):
            g.add(handrail(0.546), M=wall("D", z) @ place(0, x, 0.0, rz=90))
    g.add(soft.bag(0.42, 0.25, 0.2, "nomex", 1, tag="CTB 1.0  S/N 1188", contents="KIBO · SPARES"), M=wall("D", 19.2) @ place(0.0, 0.42, 0.006, rz=88))
    g.add(soft.bag(0.36, 0.22, 0.16, "nomex-blue", 3, tag="IFM TOOLS  4", contents="HATCH SEAL KIT"), M=wall("D", 18.85) @ place(0.0, -0.45, 0.006, rz=93))
    # Along the module: the network's cables under the port overhead rail, the air hose on the deck from the adapter to the first screen.
    for k in range(3):
        for s, a, b in ((-1, Z[0] + 0.1, Z[1] - 0.1), (-1, Z[3] - 0.1, Z[5] - 0.2), (1, Z[3] - 0.1, Z[5] - 0.2)):
            n = max(3, int((b - a) / 0.45))
            pts = [(s * (0.775 + R.uniform(-0.02, 0.02)), 0.885 + R.uniform(-0.015, 0.01) - 0.011 * k, a + (b - a) * i / n) for i in range(n + 1)]
            g.add(cable(pts, (0.0042, 0.0033, 0.005)[k], ("cable-white", "cable-blue", "cable-black")[k], ends=(True, True), tags=[f"W{R.randint(100, 999)}"], seed=30 + k * 3 + s, res=0.5))
    hx, hy = HOSE
    z = Z[5]
    g.add(duct([(hx, hy, FWD), (hx, hy, FWD - 0.4), (hx - 0.01, hy, z + 0.35), (hx - 0.01, hy - 0.02, z + 0.05), (hx - 0.05, hy - 0.12, z - 0.12), (-0.62, -0.72, z - 0.36), (-0.76, -0.74, z - 0.62), (-0.90, -0.86, z - 0.86)], 0.054, "duct-white", seg=14, pitch=0.026))
    hx, hy = WIRES
    g.add(bundle([(hx, hy, FWD), (hx, hy, FWD - 0.5), (hx, hy, z + 0.3), (hx + 0.01, hy - 0.02, z + 0.02), (hx + 0.10, hy - 0.10, z - 0.07), (0.70, -0.66, z - 0.10), (0.80, -0.80, z - 0.10), (0.86, -0.90, z - 0.10)], 7, 0.024, 77, tie=0.3))
    # cables from the hub's outlets, each to its place
    for i, (a, b, m, r) in enumerate((((-1.03, 0.70, 15.95), (-0.985, 0.60, 14.45), (-0.86, 0.80, 15.2), 0.004), ((1.03, -0.70, 17.0), (0.99, -0.62, 17.6), (0.93, -0.70, 17.3), 0.0048))):
        a, b, m = Vector(a), Vector(b), Vector(m)
        s = Vector((-1 if a.x > 0 else 1, 0, 0))
        for p in (a, b):
            q = Vector((math.copysign(1.05, p.x), p.y, p.z))
            g.add(connector(0.0115), M=Matrix.Translation(q) @ s.to_track_quat("Z", "Y").to_matrix().to_4x4())
        A, B = Vector((math.copysign(1.05, a.x), a.y, a.z)) + s * 0.028, Vector((math.copysign(1.05, b.x), b.y, b.z)) + s * 0.028
        g.add(cable([A, A + s * 0.05, m, B + s * 0.05, B], r, "cable-white", ends=(True, True), tags=[f"W{R.randint(1000, 9999)}"], seed=50 + i))
    # Spare cable coiled up beside the hatchways, a tablet and samples waiting to go through them.
    for side, x, y, k in (("R", -0.635, 0.70, 1), ("L", 0.60, 0.73, 2)):
        g.add(coil(0.062, 5, 0.0034, ("cable-white", "cable-blue")[k % 2], k, 0.1), M=wall(side, HUB) @ place(x, y, 0.004))
    F = corner("DR", 16.05) @ place(0, FACE / 2 - 0.02, 0.004)
    at, inv = Vector((0.66, -0.36, 15.98)), F.inverted()
    g.add(gear.arm([(0, 0, 0.02), inv @ Vector((0.82, -0.50, 16.0)), inv @ at]), M=F)
    T = basis(at + Vector((-0.012, 0.03, 0)), (0, 0.05, 1), (0.35, 1, 0))
    if (T.to_3x3() @ Vector((0, 0, 1))).x > 0:
        T = basis(at + Vector((-0.012, 0.03, 0)), (0, 0.05, -1), (0.35, 1, 0))
    g.add(gear.tablet("proc", "blue-paint", "HUB TABLET"), M=T)
    for prop, side, z, x, y, how in (("torch", "R", Z[4] + 0.587, 0.44, 0.15, "velcro"), ("camera", "L", Z[4] + 0.587, 0.47, 0.13, "velcro"), ("pouch", "R", Z[3] + 0.587, 0.0, 0.0, "velcro"), ("pen", "L", Z[4] + 0.587, 0.47, 0.03, "clip")):
        g.stow(prop, how=how, M=wall(side, z) @ place(x, y, 0.004))


def points(g):
    at = lambda side, z, d=0.55: wall(side, z) @ Vector((0, 0, d))
    g.point("nod2:eps:0", "eps", "RPCM panel", at("R", (Z[0] + Z[1]) / 2))
    g.point("nod2:laptop:7", "laptop", "PCS laptop", (-0.17, 0.36, 14.1))
    g.point("port:n2-zenith", "port", "PMA-3 · Crew Dragon", (0, 0.55, HUB))
    g.point("port:n2-nadir", "port", "Cygnus · berthed", (0, -0.55, HUB))
