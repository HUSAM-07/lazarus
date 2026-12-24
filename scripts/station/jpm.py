"""Kibo, the Japanese laboratory: the biggest and the cleanest. White cloth over the places that wait for work, four facilities, a freezer,
a glovebox, the arm's console and, at the far end, two round windows over the airlock. From Harmony (x = 2.95) to x = 13.6, about z = 16.5."""
import math
from mathutils import Matrix, Vector
import jpm_end as far, jpm_racks as jr
from col import tape_roll
from col_parts import *
from kit import gear, living as lv, node, racks, soft, structure as st
from kit.geo import basis, euler, lathe, place
from kit.parts import *
from kit.scene import Group, rng
from kit.structure import E, FACE, W, corner, wall

P = 1.086
X = (2.95, 4.08, 5.21, 6.77, 7.856, 8.942, 10.028, 11.114, 12.2, 13.6)   # hatch bay | freezer | ceiling hatch | five bays | the end
Z = 16.5
MID = lambda i: (X[i] + X[i + 1]) / 2
HUB = 5.99
TEXEL = 0.0062
SIZE = 2048
ROOM = ((X[0], -W, Z - W), (X[-1], W, Z + W))
AIR = ((X[0] - 0.02, -0.98, Z - 0.98), (X[-1] - 0.05, 0.98, Z + 0.98))
CELL = 0.17
on = lambda side, u: wall(side, u, "x", (Z, 0))
at = lambda k, u: corner(k, u, "x", (Z, 0))
FAR = basis((X[-1], 0, Z), (0, 0, 1), (0, 1, 0))
HATCH = basis((X[0], 0, Z), (0, 0, -1), (0, 1, 0))
SIDE = dict(L="A", R="F", D="D", O="O")
code = lambda side, i: f"JPM1{SIDE[side]}{i + 1}"
LOADS = [("JPM LAMPS", None), ("FREEZER", None), ("GLOVEBOX", None), ("ARM", None)]


def build():
    g = Group("jpm")
    walls(g)
    hub(g)
    deck_(g)
    corners(g)
    end(g)
    hatchway(g)
    lived_in(g)
    points(g)
    return g


# ---------------------------------------------------------------- walls
def walls(g):
    g.add(racks.rack("freezer", "jpm:melfi", code("L", 1), 2), M=on("L", MID(1)))
    g.add(racks.rack("glovebox", "jpm:msg", code("L", 3), 1), M=on("L", MID(3)))
    g.add(jr.biology("jpm:bio", code("L", 4)), M=on("L", MID(4)))
    g.add(jr.furnace("jpm:gf", code("L", 6)), M=on("L", MID(6)))
    g.add(jr.bags("jpm:b1", code("R", 1), 1, 5), M=on("R", MID(1)))
    g.add(jr.fluids("jpm:fp", code("R", 4)), M=on("R", MID(4)))
    g.add(jr.bench("jpm:mp", code("R", 5)), M=on("R", MID(5)))
    g.add(renumber(racks.rack("power", "jpm:eps", code("R", 7), 5)), M=on("R", MID(7)))
    g.add(jr.console("jpm:rms", code("L", 8)), M=on("L", MID(8) - 0.12))
    g.add(jr.bags("jpm:b2", code("O", 5), 2, 2), M=on("O", MID(5)))
    for n, (side, i) in enumerate((("L", 0), ("R", 0), ("R", 3), ("L", 5), ("R", 6), ("L", 7), ("O", 1), ("O", 3), ("O", 7), ("R", 8))):
        g.add(dummy(code(side, i), n, lines=0.24 if n in (2, 3, 7) else 0, swap=n % 2 == 1), M=on(side, MID(i)))
    for i in (4, 6):
        k = lv_closet(f"jpm:o{i}", code("O", i), i)
        g.add(k, M=on("O", MID(i)))
    for i in (0, 8):
        n = Group()
        w = X[i + 1] - X[i]
        n.add(plate(w, RH + 0.1, 0.002, 0, "grey", 0), 0, 0, -0.06, res=0.2)
        for k in range(2):
            q = slab(w - 0.05, RH / 2 - 0.006, step=0.4)
            dress(q, rng(i + k), w * 0.7, 0.7, 0.005, 2)
            n.add(q, 0, (k - 0.5) * RH / 2, -0.006)
        g.add(n, M=on("O", MID(i)))
    # the strips beside the places that are wider than a rack
    for side in "LRO":
        for i in (0, 1, 8):
            if side == "O" and i != 1:
                continue
            w = (X[i + 1] - X[i] - RW) / 2
            for q in (-1, 1):
                e = w + q * (0.12 if (side, i) == ("L", 8) else 0)
                u = X[i] + e / 2 if q < 0 else X[i + 1] - e / 2
                if (side, i) == ("L", 8):
                    e = w - 0.12 if q < 0 else w + 0.12
                    u = X[i] + e / 2 if q < 0 else X[i + 1] - e / 2
                g.add(fill(e - 0.004, seed=i * 5 + q, kind="panel"), M=on(side, u))
    for i in range(9):
        for side in "LROD":
            if (side, i) == ("O", 2):
                continue
            g.add(lv.dark(1.62, 2.3), M=on(side, MID(i)) @ place(0, 0, -0.60))
    for side in "LRO":      # behind the seams between racks
        for i in range(3, 9):
            g.add(plate(0.10, 1.96, 0.001, 0, "steel-dark", 0), M=on(side, X[i]) @ place(0, 0, -0.062), res=0.15)
    # tall rails on the posts between the racks
    for side, u, y, L in (("L", X[1], 0.0, 1.054), ("R", X[1], 0.25, 0.546), ("L", X[4], -0.35, 0.546), ("R", X[4], 0.0, 1.054), ("R", X[6], 0.0, 1.054), ("L", X[6], 0.0, 1.054),
                          ("L", X[7], 0.0, 1.054), ("R", X[7], -0.3, 0.546), ("R", X[8], 0.1, 1.054), ("O", X[6], 0.0, 0.546), ("O", X[8], 0.0, 1.054)):
        g.add(handrail(L), M=on(side, u) @ place(0, y, 0.006, rz=90))


def renumber(g):
    """The kit's power rack carries Destiny's panel numbers: give it Kibo's."""
    def swap(t):
        for a, b in {"LA1A3A": "J1F7A", "LA1A4B": "J1F7B", "LA2A1C": "J1F7C", "LA2B3D": "J1F7D", "LA1B2E": "J1F7E", "LA2B1F": "J1F7F", "MDM LA-": "MDM J-"}.items():
            t = t.replace(a, b)
        return t
    def walk(k):
        k.labels = [({**d, "t": swap(d["t"])}, M) for d, M in k.labels]
        for it in k.items:
            if isinstance(it[0], Group):
                walk(it[0])
    walk(g)
    return g


def lv_closet(id, code_, seed):
    """An overhead locker: two white doors, soft things behind them."""
    g = shell(code_)
    for s in (-1, 1):
        d = Group()
        w = 0.482
        d.add(plate(w, 1.10, 0.014, 0.014, "white-clean", 0.003), s * -w / 2, 0, 0)
        d.add(paddle(), s * -(w - 0.05), -0.1, 0.014, rz=90)
        d.label(("CLOTHES · TOWELS", "FOOD · WATER", "CREW HEALTH", "FILTERS")[(seed + (s > 0)) % 4], s * -w / 2, 0.46, 0.0144, h=0.0125)
        d.add(plate(0.30, 0.0022, 0.0003, 0, "plastic-green", 0), s * -w / 2, 0.435, 0.014)
        part_label(d, s * -w / 2, 0.33, 0.0144, h=0.003)
        d.add(velcro(0.05, 0.05), s * -w * 0.4, 0.05, 0.014, rz=2)
        t = f"{id}:{'ab'[s > 0]}"
        g.control(t, "door", d, s * (w + 0.002), -0.21, -0.004, axis=(0, s, 0), range=(0, 100), detents=[0, 100], shape="pinch", at=(s * -(w - 0.05), -0.1, 0.018), out=(0, 0, 1), along=(1, 0, 0), radius=0.01, label="Locker door")
        q = g.inside(t)
        q.add(plate(w, 1.10, 0.001, 0, "alu", 0), s * w / 2, -0.21, -0.26, res=0.3)
        q.add(bag(0.42, 0.42, 0.24, "nomex-blue" if s > 0 else "nomex", 1, tag="JEM CTB 1.0  06" + str(seed + s), contents="CREW 2"), s * w / 2, -0.21, -0.255, rz=s * 2)
    p = slab(jr.IWK, 0.40, step=0.5)
    p.add(grille(0.60, 0.20, "white-clean", "louvre"), 0, -0.02, 0.005)
    p.label("CABIN AIR SUPPLY", 0, 0.125, 0.0054, h=0.0095)
    dress(p, rng(seed), 0.7, 0.3, 0.005, 1)
    g.add(p, 0, 0.57, -0.004)
    return g


# ---------------------------------------------------------------- the bay under the stowage module
def hub(g):
    w = X[3] - X[2]
    g.add(node.port(w - 0.004, 1.60, "TO STOWAGE", "FWD", "AFT", arrow="↑ "), M=on("O", HUB), mats={"olive": "white"})
    for u in (X[2], X[3]):
        g.add(plate(0.06, 1.95, 0.001, 0, "steel-dark", 0), M=on("O", u) @ place(0, 0, -0.012), res=0.2)
    d = Group()
    d.add(st.door("jpm:elm", "Stowage module"), mats={"white": "alu-bead"})
    d.label("LOGISTICS MODULE\nPRESSURIZED SECTION", 0.0, 0.33, 0.035, style="plate", h=0.016)
    g.add(d, M=on("O", HUB) @ place(0, 0, -0.10))
    g.add(node.sleeve(0.4, E + 0.012, 0.21, "white"), M=on("O", HUB) @ place(0, 0, -0.08), res=0.3)
    for side in "LR":
        k = Group("hubwall")
        k.add(plate(w, RH + 0.1, 0.002, 0, "grey", 0), 0, 0, -0.05, res=0.3)
        for s in (-1, 0, 1):
            k.add(slim_track(1.6), s * (w / 2 - 0.018), 0, 0.0)
        if side == "L":     # the wall of small things: a big panel each side, screens and boxes
            for s in (-1, 1):
                for r in range(2):
                    q = slab(w / 2 - 0.04, RH / 2 - 0.006, step=0.4)
                    dress(q, rng(s * 2 + r), 0.5, 0.6, 0.005, 3)
                    k.add(q, s * w / 4, (r - 0.5) * RH / 2, -0.005)
            k.add(gear.audio_unit("jpm"), -0.55, 0.28, 0.0)
            k.add(gear.tablet("proc", "black", "JEM TABLET 1"), -0.26, 0.42, 0.012, rz=-1)
            k.add(far.camera_ball("jpm:ball"), 0.24, 0.30, 0.0)
            node.stickers(k, [(-0.6 + i * 0.115, 0.62 - (i % 2) * 0.02, 0.0004) for i in range(6)], 14)
            sheet(k, 0.52, 0.42, 0.0004, 0.14, 0.19, 2, "WEEK 51 · KIBO", 4)
            sheet(k, 0.52, 0.18, 0.0004, 0.14, 0.17, -2, "ARM · DAILY CHECK", 8)
            k.add(sockets(0.44, 0.24, "UTILITY OUTLET PANEL 2", 6, 2, 44), -0.42, -0.28, 0.0)
            k.add(gear.small_box(0.24, 0.17, 0.09, "white-clean", "VIDEO SWITCHER", 4, 4), 0.20, -0.18, 0.0)
            k.add(gear.small_box(0.16, 0.12, 0.07, "alu-cast", "NETWORK HUB 1", 8, 3), 0.50, -0.22, 0.0, rz=1)
            k.add(bundle([(-0.30, -0.22, 0.04), (-0.12, -0.33, 0.05), (0.05, -0.36, 0.04), (0.14, -0.27, 0.05)], 4, 0.010, 21))
            k.add(bundle([(0.26, -0.27, 0.05), (0.34, -0.38, 0.05), (0.44, -0.36, 0.04), (0.48, -0.28, 0.04)], 4, 0.009, 22))
        else:
            for s in (-1, 1):
                k.add(cloth_front(round(w / 2 - 0.04, 3), RH - 0.02, s > 0, "nomex", 0.009), s * w / 4, 0, -0.004)
                for q in range(6):
                    for e in (-1, 1):
                        k.add(stud(), s * w / 4 + e * (w / 4 - 0.035), (q - 2.5) * 0.29, 0.001)
            for i, (x, y, bw, bh, bd, m, t, c) in enumerate(((-0.39, 0.50, 0.42, 0.25, 0.18, "nomex", "JEM CTB 0.5  121", "TOWELS"), (0.40, 0.48, 0.42, 0.25, 0.18, "nomex-blue", "JEM CTB 0.5  125", "EXERCISE BELTS"), (-0.38, 0.12, 0.42, 0.42, 0.24, "nomex", "JEM CTB 1.0  131", "RETURN · FRAGILE"), (0.38, 0.10, 0.42, 0.42, 0.24, "nomex", "JEM CTB 1.0  133", "LIGHT UNITS"), (0.0, -0.45, 0.84, 0.50, 0.24, "nomex", "JEM M-01  015", "FOAM · CLOTH COVERS"))):
                k.add(bag(bw, bh, bd, m, i, tag=t, contents=c), x, y, -0.032, rz=(-2, 3, 1.5, -2.5, 1)[i])
            for y, z in ((0.50, 0.19), (0.12, 0.25), (-0.46, 0.25)):
                k.add(soft.bungee((-0.74, y, 0.012), (0.74, y - 0.015, 0.012), z), mats={"webbing-blue": "webbing"} if y < 0 else None)
            k.solid(1.4, 1.5, 0.22, 0, 0, 0)
        g.add(k, M=on(side, HUB))


# ---------------------------------------------------------------- deck
@part(res=0.8)
def _foot_plate(w=0.36, h=0.26):
    """Where feet hook in: a blue perforated plate on four posts."""
    H = [circle(0.0115, 10, (i - 3.5) * 0.042, (j - 2) * 0.042) for i in range(8) for j in range(5)]
    g = prism(rect(w, h, 0.02, 4), 0.006, "blue-anod", c=0.0012, holes=H, hole_depth=0.006).moved(place(0, 0, 0.040))
    g.add(prism(rect(w - 0.01, h - 0.01), 0.0005, "blue-anod", c=0), place(0, 0, 0.0395, rx=180))
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(lathe([(0.008, 0), (0.008, 0.040)], "steel", 10), place(sx * (w / 2 - 0.025), sy * (h / 2 - 0.025), 0))
    return g


def foot_plate():
    g = Group("footplate")
    g.add(_foot_plate())
    for s in (-1, 1):
        g.add(strap([(s * 0.09 - 0.055, 0.02, 0.046), (s * 0.09 - 0.05, 0.02, 0.09), (s * 0.09, 0.02, 0.112), (s * 0.09 + 0.05, 0.02, 0.09), (s * 0.09 + 0.055, 0.02, 0.046)], 0.036, [(-1, 0, 0), (-1, 0, 0.5), (0, 0, 1), (1, 0, 0.5), (1, 0, 0)], "webbing-black", 0.002))
    g.solid(0.36, 0.26, 0.05, 0, 0, 0)
    return g


def deck_(g):
    for i in range(9):
        L = X[i + 1] - X[i]
        g.add(deck(round(L, 3), i + 3, (2, 1, 2, 2, 1, 2, 2, 1, 2)[i], code("D", i)), M=on("D", MID(i)))
    for u, x, y, r, L in ((X[1], 0, 0, 90, 1.054), (HUB, 0, -0.48, 0, 1.054), (MID(3), 0, 0.5, 0, 0.546), (X[5], 0, 0, 90, 1.054), (MID(5), 0, -0.50, 0, 0.546), (X[7], 0, 0.05, 90, 0.546), (X[8], 0, 0, 90, 1.054)):
        g.add(handrail(L), M=on("D", u) @ place(x, y, 0.006, rz=r))
    for u, s, rz in ((MID(8) - 0.12, -0.50, 0), (MID(4), 0.44, 180), (MID(6) + 0.1, -0.46, 4), (MID(3), -0.42, -3)):
        g.add(foot_plate(), M=on("D", u) @ place(0, s, 0.004, rz=rz))


# ---------------------------------------------------------------- corners
@part
def _tube_tray(L=0.60, w=0.13):
    """A lamp with rounded ends in a white tray."""
    g = prism(rect(L, w, w / 2 - 0.001, 9), 0.042, "white-clean", c=0.004, holes=[rect(L - 0.036, w - 0.036, w / 2 - 0.019, 9)], hole_depth=0.012)
    return g.add(prism(rect(L - 0.036, w - 0.036, w / 2 - 0.019, 9), 0.0005, "lens", c=0, side=False), place(0, 0, 0.031))


def tube_lamp(g, id, x, y, z, power=13.5):
    k = Group("lamp")
    k.add(_tube_tray())
    k.lamp(0.53, 0.085, 0, 0, 0.0445, power=power, color=(1.0, 0.99, 0.972))
    knob(k, id, 0.34, 0.0, 0.0, "Lamp", r=0.0095, range=(0, 60), detents=[0, 60], value=60)
    k.label("LAMP", 0.34, 0.025, 0.0004, h=0.0048)
    g.add(k, x, y, z)


def overhead(id, L, seed=0):
    g = Group("corner")
    g.add(plate(L, FACE, 0.003, 0, "white-clean", 0), 0, 0, -0.03, res=0.5)
    for s in (-1, 1):
        g.add(slim_track(round(L, 3)), 0, s * (FACE / 2 - 0.018), -0.001, rz=90)
        g.add(box(L, 0.036, 0.03, "alu", 0.0015), 0, s * (FACE / 2 - 0.018), -0.031)
    q = -1 if seed % 2 else 1
    tube_lamp(g, f"{id}:lamp", -q * (L / 2 - 0.40), 0.05, -0.027)
    g.add(grille(0.22, 0.17, "white-clean", "louvre"), q * (L / 2 - 0.15), 0.04, -0.027)
    if seed % 3 == 1:
        g.label("AIR SUPPLY · DO NOT COVER", q * (L / 2 - 0.15), -0.062, -0.0265, h=0.0055)
    return g


def lower(L, seed=0):
    """Deck corner: long blue covers, a gap between them where the cables show."""
    R = rng(seed + 31)
    g = Group("corner")
    g.add(plate(L, FACE, 0.003, 0, "steel-dark", 0), 0, 0, -0.06, res=0.4)
    for s in (-1, 1):
        g.add(slim_track(round(L, 3)), 0, s * (FACE / 2 - 0.018), -0.001, rz=90)
        g.add(box(L, 0.036, 0.06, "alu", 0.0015), 0, s * (FACE / 2 - 0.018), -0.061)
    g.add(strands(round(L, 3), 5, seed % 2, 0.075, 0.005), 0, -0.066, -0.057)
    p = slab(round(L - 0.012, 4), 0.135, "blue-paint", 0.004, step=0.42)
    p.label(("TRAY 1 · DATA", "TRAY 2 · 120 V", "TRAY 3 · WATER")[seed % 3], -L * 0.3, 0.045, 0.0044, h=0.0075, color="#e6ebf0")
    dress(p, R, L * 0.8, 0.09, 0.004, 3)
    g.add(p, 0, 0.060, -0.008)
    q = slab(round(L * 0.42, 4), 0.125, "blue-paint", 0.004, step=0.6)
    g.add(q, (-1 if seed % 2 else 1) * L * 0.27, -0.072, -0.008)
    return g


def corners(g):
    for i in range(9):
        u, L = MID(i), round(X[i + 1] - X[i], 3)
        for j, k in enumerate(("OL", "OR")):
            g.add(overhead(f"jpm:{k}{i + 1}", L, i + j), M=at(k, u))
            g.add(lv.backing(L + 0.004), M=at(k, u))
            if (i + j) % 3 == 0:
                g.add(handrail(0.546 if (i + j) % 2 else 1.054), M=at(k, u) @ place(0, -(FACE / 2 - 0.018), 0.0035))
        for j, k in enumerate(("DL", "DR")):
            g.add(lower(L, i * 2 + j), M=at(k, u))
            g.add(lv.backing(L + 0.004), M=at(k, u))
            if (i + j) % 3 == 1:
                g.add(handrail(1.054 if i != 5 else 0.546), M=at(k, u) @ place(0, FACE / 2 - 0.018, 0.0035))


# ---------------------------------------------------------------- ends
def end(g):
    g.add(far.far_wall("jpm:alk"), M=FAR)
    g.add(collar(), M=FAR)
    g.add(collar(), M=HATCH)
    # forward of the airlock: a laptop shelf's wall of sockets, breathing masks; over it all, bags along the wall's top
    k = Group()
    k.add(sockets(0.50, 0.36, "PLATFORM INTERFACE · POWER, VIDEO, DATA", 7, 3, 51), -0.21, 0.30, 0.012)
    k.add(gear.small_box(0.22, 0.16, 0.09, "white-clean", "RANGE COMPUTER", 5, 3), 0.27, 0.34, 0.012)
    k.add(gear.tablet("airlock", "blue-paint", "AIRLOCK TABLET"), 0.25, 0.08, 0.026, rz=-2)
    k.add(gear.fire_locker(0.24, 0.52, "jpm:pfe"), -0.30, -0.35, 0.022)
    k.add(gear.mask_locker(0.24, 0.52, "jpm:pba"), 0.02, -0.35, 0.022)
    k.add(soft.zipbag(0.16, 0.2, 2, "SEAL WIPES\nQTY 20"), 0.33, -0.30, 0.012, rz=5)
    g.add(k, M=on("R", MID(8)))
    t = Group()
    for i, (x, m, c) in enumerate(((-0.55, "nomex", "WINDOW CLOTHS"), (0.0, "nomex-blue", "AIRLOCK TOOLS"), (0.52, "nomex", "CAMERA LENSES"))):
        t.add(bag(0.36, 0.16, 0.14, m, i, tag="JEM  2" + str(i + 11), contents=c), x, 0.94, 0.02, rz=(1.5, -2, 2)[i])
    t.add(soft.bungee((-0.85, 0.94, 0.02), (0.85, 0.94, 0.02), 0.15))
    # a camera at the left window, on its black arm
    c = Group()
    c.add(gear.arm([(0, 0, 0), (0.10, 0.06, 0.12), (0.17, 0.12, 0.19)]))
    c.add(lv.still_camera("zoom", "CAM 2", True, 4), 0.185, 0.13, 0.225, ry=172, rx=-6)
    t.add(c, -0.92, 0.36, 0.03)
    t.add(gear.warning_panel("jpm:end"), -0.86, -0.42, 0.018, rz=90, s=0.9)
    t.add(gear.smoke_detector(), 0.0, 0.66, 0.012)
    t.add(emergency_lamp(), -0.86, 0.02, 0.012)
    t.lamp(0.105, 0.03, -0.86, 0.02, 0.034, power=70, color=(1.0, 0.86, 0.6), layer="emergency")
    for s in (-1, 1):
        t.add(handrail(0.216), s * 0.10, 0.36, 0.012, rz=90)
    g.add(t, M=FAR)
    g.add(lv.dark(2.7, 0.7), M=basis((X[-1] + 0.10, 1.40, Z), (0, 0, 1), (0, 1, 0)))
    for s in (-1, 1):
        g.add(handrail(0.546), M=FAR @ place(s * 0.985, 0.0 if s < 0 else 0.33, 0.012, rz=90))


def hatchway(g):
    g.add(st.bulkhead("jpm:port", "TO NOD 2", 2), M=HATCH)
    g.control("hatch:n2-jpm", "door", st.door("hatch:n2-jpm", "Harmony starboard"), M=HATCH, motion="slide", range=(0, 1), value=0, label="Harmony starboard", baked=st.hatch_open(HATCH))
    g.add(lv.dark_ring(2.4), M=HATCH)
    for s in (-1, 1):
        g.add(st.bar_c(1.15), M=Matrix.Translation((X[0] + 0.62, 0.965, Z + s * (E + 0.02))) @ euler(0, 90, 0) @ euler(0, 0, 180 if s < 0 else 0))
    g.lamp(1.0, 1.0, M=basis((X[0] - 0.10, 0, Z), (0, 0, -1), (0, 1, 0)), power=0.8, color=(1, 0.95, 0.88))
    x = X[0]
    g.add(duct([(x, -0.445, Z + 0.43), (x + 0.10, -0.47, Z + 0.44), (x + 0.26, -0.60, Z + 0.50), (x + 0.50, -0.75, Z + 0.62), (x + 0.90, -0.79, Z + 0.71), (x + 1.35, -0.78, Z + 0.72), (x + 1.6, -0.70, Z + 0.70)], 0.052, "duct-white", seg=14, pitch=0.026))
    g.add(duct_collar(0.052), M=basis((x + 1.6, -0.70, Z + 0.70), (0, 0, 1), (0.95, 0.31, 0)) @ euler(-90, 0, 0))


# ---------------------------------------------------------------- lived in
def lived_in(g):
    worn(g, HATCH @ place(0, 0, 0.0003), [(-0.72, -0.40, 0.10, 0.30, 90, 2), (0.71, -0.38, 0.10, 0.34, 90, 1), (-0.30, -0.80, 0.5, 0.12, 0, 4)])
    for u, x, y, r, n in ((MID(1), 0.1, 0.1, 0, 4), (MID(4), -0.2, 0.3, 30, 1), (MID(6), 0.1, -0.2, -20, 2), (MID(8), 0.0, 0.1, 60, 5)):
        worn(g, on("D", u) @ place(0, 0, 0.0042), [(x, y, 0.6, 0.35, r, n)])
    worn(g, FAR @ place(far.LOCK[0], far.LOCK[1], 0.0446), [(0.44, -0.39, 0.10, 0.05, 45, 2), (-0.02, -0.588, 0.2, 0.03, 0, 1)])
    for side, i, x, y, n in (("L", 4, 0.27, -0.618, 0), ("L", 6, 0.27, -0.659, 1), ("R", 4, 0.27, -0.648, 1), ("R", 5, 0.27, -0.659, 0)):
        g.add(lint(0.30, 0.10, n), M=on(side, MID(i)) @ place(x, y, 0.0065))
    seat_laptop(g, "jpm:laptop:5", "cells", "PCS 14", (9.50, -0.02, Z - 0.60), (1, 0, 0), (0, 0.25, -1), at("DL", 9.10) @ place(0, FACE / 2 - 0.02, 0.004), (9.08, -0.38, Z - 0.70), ((8.96, 0.40, Z - W + 0.01), (0, 0, 1)), cord="PCS PWR W0781")
    seat_laptop(g, "jpm:laptop:6", "rms", "RLT 1", (12.72, 0.12, Z + 0.62), (-1, 0, 0), (0.12, 0.2, 1), at("DR", 12.4) @ place(0, FACE / 2 - 0.02, 0.004), (12.35, -0.28, Z + 0.74), ((12.45, 0.50, Z + W - 0.02), (0, 0, -1)), "Arm laptop", "RLT PWR W0790", 6)
    N = Vector((0, 0, 1))
    long = loom(Vector((-0.55, 0.05, 0)), Vector((0.55, -0.06, 0)), N, N, 5, 0.11, 82, flags=2)
    for side, u, y, rz, swap in (("L", X[4], -0.62, 0, {}), ("R", X[8], -0.15, 180, {"cable-white": "cable-black"}), ("L", X[7], -0.60, 180, {"cable-blue": "cable-grey"}), ("R", X[5], -0.62, 0, {"cable-white": "cable-grey"})):
        g.add(long, M=on(side, u) @ place(0, y, 0.012, rz=rz), mats=swap)
    lv.run(g, lambda u: at("OR", u), 5.3, 11.0, 4, y=-0.085, seed=6)
    lv.run(g, lambda u: at("OL", u), 9.2, 13.2, 3, y=-0.085, seed=7)
    # grey hoses to the platform's cooling loop, yellow and black tags on them
    for i in range(2):
        q = i * 0.055
        g.add(cable([(11.9 - q, -0.82, Z + 0.80), (12.3, -0.80 + q, Z + 0.78), (12.9, -0.79 + q, Z + 0.76 + q * 0.4), (13.3, -0.82 + q, Z + 0.72), (13.50, -0.88 + q, Z + 0.62 + q), (13.62, -0.90 + q, Z + 0.60 + q)], 0.021, "hose-grey", 10, res=0.6))
    g.label("COOLANT RETURN", 0, 0, style="caution", h=0.006, w=0.09, hh=0.035, M=basis((12.6, -0.735, Z + 0.74), (1, 0, 0), (0, 0.7, 0.7)))
    # bags on two of the cloth walls, held by belts
    for side, i, items in (("L", 7, ((-0.26, 0.30, 0.42, 0.42, 0.24, "nomex", "JEM CTB 1.0  140", "SAMPLE RETURN"), (0.23, 0.32, 0.42, 0.42, 0.24, "nomex", "JEM CTB 1.0  141", "FURNACE CARTRIDGES"), (0.0, -0.25, 0.84, 0.50, 0.24, "nomex-blue", "JEM M-01  019", "PLATFORM SPARES"))),
                           ("R", 6, ((-0.24, 0.44, 0.42, 0.25, 0.18, "nomex", "JEM CTB 0.5  150", "WIPES · GLOVES"), (0.24, 0.42, 0.42, 0.25, 0.18, "fabric-red", "BREATHING MASKS", "QTY 3"), (0.05, -0.05, 0.42, 0.42, 0.24, "nomex", "JEM CTB 1.0  152", "CUBE SATELLITES")))):
        k = Group()
        for n, (x, y, w, h, d, m, t, c) in enumerate(items):
            k.add(bag(w, h, d, m, n, tag=t, contents=c), x, y, -0.030, rz=(-2, 1.5, 1)[n])
            k.add(soft.bungee((x - w / 2 - 0.045 if abs(x) + w / 2 < 0.45 else -0.49, y, 0.012), (min(0.49, x + w / 2 + 0.045), y - 0.01, 0.012), d + 0.012))
        k.solid(0.9, 1.0, 0.2, 0, 0.05, 0)
        g.add(k, M=on(side, MID(i)))
    # what is stuck on the others
    k = Group()
    sheet(k, -0.25, 0.42, 0, 0.14, 0.19, 2, "HATCH · CLOSING STEPS", 5)
    sheet(k, -0.08, 0.40, 0, 0.14, 0.19, -1.5, "FREEZER · RACK MAP", 7)
    node.pin_photo(k, 1, 0.12, 0.42, 0, 4)
    node.pin_photo(k, 3, 0.22, 0.40, 0, -5)
    k.add(tape_roll(), 0.30, 0.12, 0.024)
    k.add(lv.wipes(), -0.22, 0.10, 0.0, rz=-3)
    k.add(node.pouches(0.50, 0.44, "nomex-blue", 7), 0.05, -0.30, 0.0)
    g.add(k, M=on("R", MID(0)) @ place(0, 0, 0.014))
    k = Group()
    k.add(coil(0.09, 5, 0.0038, "cable-white", 0), -0.2, 0.35, 0.02)
    k.add(coil(0.09, 5, 0.0038, "cable-white", 1), 0.22, 0.05, 0.02, s=0.8, mats={"cable-white": "cable-black"})
    k.add(soft.zipbag(0.16, 0.2, 1, "TIE WRAPS\nQTY 100"), 0.10, 0.45, 0.0, rz=5)
    k.add(lv.towel(0.22, 0.34, 1), -0.15, -0.25, 0.056)
    k.add(handrail(0.546), -0.05, -0.25, -0.004)
    g.add(k, M=on("L", MID(0)) @ place(0, 0, 0.014))
    k = Group()
    k.add(node.headset(), 0.25, 0.45, 0.002)
    k.add(gear.tablet("temps", "black", "JEM TABLET 2"), -0.15, 0.30, 0.012, rz=2)
    sheet(k, 0.20, 0.12, 0, 0.14, 0.19, 3, "FLUID CASSETTE · SWAP", 10)
    k.add(tape_roll(0.036, 0.05), -0.30, 0.02, 0.026, mats={"tape-grey": "kapton"})
    k.add(lv.towel(0.22, 0.34, 1), 0.05, -0.36, 0.056, mats={"towel": "fabric-navy"})
    k.add(handrail(0.546), 0.0, -0.36, -0.004)
    g.add(k, M=on("R", MID(3)) @ place(0, 0, 0.014))
    k = Group()
    node.emblem(3, 0.09)
    k.add(node.emblem(3, 0.11), 0.0, 0.36, 0.0006)
    k.label("KIBO CREW · LAB 3", 0.0, 0.21, 0.0006, h=0.020)
    k.add(soft.net(0.62, 0.46, 0.13, cell=0.085, seed=5, bulge=0.09), 0.0, -0.42, 0.0)
    k.add(bag(0.42, 0.25, 0.18, "nomex-blue", 1, tag="JEM CTB 0.5  160", contents="HOUSEKEEPING"), 0.0, -0.42, 0.004, rz=8)
    g.add(k, M=on("L", MID(5)) @ place(0, 0, 0.014))
    # pennants on a string under the lamps of the far end
    s = Group()
    a, b = Vector((-0.45, 0, 0)), Vector((0.45, 0, 0))
    s.add(cable([a, a.lerp(b, 0.5) + Vector((0, -0.05, 0.01)), b], 0.0014, "webbing", 6))
    for i in range(9):
        t = (i + 0.5) / 9
        s.add(pennant(), -0.45 + 0.9 * t, -0.05 * (1 - (2 * t - 1) ** 2) - 0.002, 0.008, rz=(1 - 2 * t) * -11, ry=(i * 37) % 9 - 4, mats={"webbing": ("plastic-red", "yellow-paint", "cable-blue", "plastic-green", "tape-white")[i % 5]})
    g.add(s, M=on("O", X[7]) @ place(0, 0.0, 0.03, rz=90) @ euler(90, 0, 0))
    for prop, side, u, x, y, how in (("torch", "L", HUB, 0.05, 0.0, "velcro"), ("bottle", "R", MID(3), 0.36, 0.42, "velcro"), ("notebook", "L", HUB, 0.62, 0.0, "velcro"), ("wrench", "R", MID(0), -0.34, 0.20, "clip")):
        S = on(side, u) @ place(x, y, 0.001 if u == HUB else 0.014)
        g.stow(prop, how=how, M=S)
        g.add(velcro(0.05, 0.05), M=S)


@part(res=0.6)
def pennant(w=0.075, h=0.10):
    g = prism(np.array([(-w / 2, 0), (0, -h), (w / 2, 0)]), 0.0008, "webbing", c=0)
    return g.add(prism(np.array([(-w / 2, 0), (0, -h), (w / 2, 0)]), 0.0002, "webbing", c=0, side=False), euler(0, 180, 0))


def points(g):
    g.point("jpm:melfi:0", "melfi", "MELFI freezer", (MID(1), 0.1, Z - 0.55))
    g.point("jpm:msg:1", "msg", "Glovebox", (MID(3), 0.2, Z - 0.5))
    g.point("jpm:eps:2", "eps", "RPCM panel", (MID(7), 0.0, Z + 0.55))
    g.point("jpm:laptop:5", "laptop", "PCS laptop", (9.50, 0.04, Z - 0.50))
    g.point("port:jem-airlock", "port", "JEM airlock", (13.1, far.LOCK[1], Z))
    g.point("port:jpm-elm", "port", "ELM-PS", (HUB, 0.62, Z))
