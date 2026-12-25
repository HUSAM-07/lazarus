"""Quest. The equipment lock (x = 2.95 to 6.3): two suits on their stands, batteries, tools, tethers, blue walls. Beyond a yellow-green
bulkhead the crew lock (to x = 7.9), where the umbilicals are and the hatch to the outside."""
import math
from mathutils import Matrix, Vector
from kit import gear, living as lv, node, racks, soft, structure as st
from kit.geo import basis, circle, euler, lathe, place, prism, strap
from kit.parts import *
from kit.scene import Group, part, rng, unique
from kit.structure import E, FACE, W, corner, wall

X = (2.95, 4.55, 6.3)               # suits | batteries, tools | crew lock
OUT, CE, EV = 7.9, 0.45, 0.4        # the hatch to space; half openings of the inner and outer hatchways
RC = 0.79                           # crew lock: from its axis to its eight walls
TEXEL = 0.0055
SIZE = 1920
ROOM = ((X[0], -W, -W), (X[2], W, W))
AIR = ((X[0] - 0.02, -0.98, -0.98), (OUT - 0.02, 0.98, 0.98))
CELL = 0.14
SKY = {"white": "sky", "cream": "sky"}
LIME = {"white": "lime-primer", "olive": "khaki"}
on = lambda side, u: wall(side, u, "x")
at = lambda k, u: corner(k, u, "x")
MID = lambda i: (X[i] + X[i + 1]) / 2


def build():
    g = Group("airlk")
    suits(g)
    work(g)
    ends(g)
    crew_lock(g)
    corners(g)
    g.add(lv.dark(2.4, 2.4), M=basis((OUT + 0.32, 0, 0), (0, 0, 1), (0, 1, 0)))
    g.add(lv.dark(3.6, 2.2), M=on("O", (X[0] + X[2]) / 2) @ place(0, 0, -0.62))
    lived_in(g)
    g.point("port:al-ev", "port", "EV hatch · no EVA today", (7.4, 0, 0))
    return lv.lighter(g)


def suits(g):
    L = X[1] - X[0]
    for side, u, turn, name, stripe, seed in (("L", 4.06, 30, "HADDAD", "red-paint", 0), ("R", 3.80, -28, "REYES", None, 1)):
        for k, (a, b) in enumerate(((X[0], u - 0.36), (u - 0.36, u + 0.36), (u + 0.36, X[1]))):
            g.add(node.closeout(round(b - a - 0.006, 4), 1.60, seed * 3 + k, (0.38, 0.62) if k != 1 else (0.5, 0.5), "sky", k == 0), M=on(side, (a + b) / 2))
        # turned a little towards whoever comes in
        S = on(side, u)
        n = 1 if (S.to_3x3() @ Vector((1, 0, 0))).x > 0 else -1
        g.add(lv.suit(f"airlk:emu{seed + 1}", name, stripe, seed), M=S @ place(0, 0.055, 0.13) @ euler(0, -n * abs(turn), 0))
        g.add(plate(0.56, 0.9, 0.02, 0.012, "alu-bead", 0.003), M=S @ place(0, 0.27, 0.0))
        for s in (-1, 1):
            for y in (-0.05, 0.62):
                g.add(box(0.06, 0.06, 0.09, "alu-cast", 0.004, r=0.008), M=S @ place(s * 0.16, y, 0.015))
        g.label(f"EMU DON / DOFF ASSY {seed + 1}", 0, 0, h=0.014, M=S @ place(0.0, 0.745, 0.0005))
        # the umbilical from the wall to the chest
        C = S @ place(0, 0.055, 0.13) @ euler(0, -n * abs(turn), 0)
        x = -0.10 if n > 0 else 0.075
        a, e = S @ Vector((-n * 0.46, -0.52, 0.0)), C @ Vector((x, 0.048, 0.538))
        out = S.to_3x3() @ Vector((0, 0, 1))
        g.add(unique(lv.umbilical([a, a + out * 0.08, a + out * 0.26, C @ Vector((-n * 0.34, -0.60, 0.42)), C @ Vector((x * 1.4, -0.56, 0.56)), C @ Vector((x, -0.20, 0.56)), C @ Vector((x, -0.04, 0.538)), e], 0.021), "umbilical", 0.8))
        g.add(lathe([(0.0235, -0.055), (0.0255, -0.052), (0.0255, -0.014), (0.019, 0.0), (0.0165, 0.004)], "alu-bead", 22), M=C @ place(x, 0.048, 0.538, rx=-90))
        g.add(connector(0.022, 0.035), M=S @ place(-n * 0.46, -0.52, 0.0, s=1.4))
        g.label("SCU " + "12"[seed], 0, 0, h=0.012, style="plate", M=S @ place(-n * 0.46, -0.455, 0.0006))
    for i, side in enumerate("DO"):
        w = (L - racks.W) / 2
        g.add(racks.rack(("stowage", "avionics")[i], f"airlk:{side}1", f"A/L1{side}1", 31 + i, variant="a", **({} if i else {"low": (1, 2)})), M=on(side, MID(0)))  # (a suit stands over the first two doors)
        for s in (-1, 1):
            g.add(node.closeout(round(w - 0.006, 4), 1.60, i * 2 + s, (0.5, 0.5), "white", False), M=on(side, MID(0) + s * (L / 2 - w / 2)))


def work(g):
    L = X[2] - X[1]
    w = (L - racks.W) / 2
    u = MID(1)
    g.add(racks.rack("stowage", "airlk:D2", "A/L1D2", 41, variant="b"), M=on("D", u))
    g.add(racks.rack("avionics", "airlk:O2", "A/L1O2", 42, variant="c"), M=on("O", u))
    g.add(lv.charger("airlk:bca", "A/L1P2"), M=on("L", u))
    for s, side in enumerate("DOLR"):
        for q in (-1, 1):
            g.add(node.closeout(round(w - 0.006, 4), 1.60, s + q + 9, (0.5, 0.5), "sky" if side in "LR" else "white", False), M=on(side, u + q * (L / 2 - w / 2)))
    R = Group("tools")
    R.add(racks.frame("A/L1S2"))
    R.add(plate(racks.IW, racks.H - 0.06, 0.003, 0.004, "sky", 0.001), 0, 0, -0.012)
    t = Group()
    lv.tool_board(t)
    R.add(t, 0, 0.36, -0.008)
    R.add(lv.boot_plate(), -0.27, -0.29, 0.16, rx=6)
    for s in (-1, 1):
        R.add(strap([(-0.27 + s * 0.12, -0.13, -0.006), (-0.27 + s * 0.12, -0.14, 0.12), (-0.27 + s * 0.12, -0.20, 0.182), (-0.27 + s * 0.12, -0.38, 0.196), (-0.27 + s * 0.12, -0.45, 0.13), (-0.27 + s * 0.12, -0.47, -0.006)], 0.025, [(0, 1, 0), (0, 1, 0.2), (0, 0.4, 1), (0, -0.4, 1), (0, -1, 0.2), (0, -1, 0)], "webbing", 0.002))
    R.label("ARTICULATING FOOT RESTRAINT", -0.27, -0.09, -0.0085, h=0.010, style="plate")
    R.add(lv.ball_arm(), 0.10, -0.14, 0.03)
    R.label("BODY RESTRAINT TETHER", 0.12, -0.07, -0.0085, h=0.009, style="plate")
    R.add(lv.bag(0.30, 0.42, 0.16, "nomex", 7, tag="SAFER  S/N 05", contents="DO NOT STACK"), 0.32, -0.36, -0.006, rz=2)
    R.add(lv.bag(0.42, 0.25, 0.18, "fabric-red", 8, tag="CREW LOCK BAG", contents="RPCM R&R"), -0.20, -0.66, -0.006, rz=-1)
    g.add(R, M=on("R", u))


def ends(g):
    # from Unity: its tunnel ends at our hatch
    U = basis((X[0], 0, 0), (0, 0, -1), (0, 1, 0))
    b = st.bulkhead("airlk:port", "TO NOD 1", 0)
    g.add(b, M=U, mats={"white": "sky", "blue-paint": "khaki"})
    g.control("hatch:n1-al", "door", st.door("hatch:n1-al", "Unity starboard"), M=U, motion="slide", range=(0, 1), value=0, label="Unity starboard", baked=st.hatch_open(U))
    for s in (-1, 1):
        g.add(st.bar_c(1.15), M=Matrix.Translation((X[0] + 0.62, 0.965, s * (E + 0.02))) @ euler(0, 90, 0) @ euler(0, 0, 180 if s < 0 else 0))
    g.lamp(1.0, 1.0, M=basis((X[0] - 0.10, 0, 0), (0, 0, -1), (0, 1, 0)), power=0.8, color=(1, 0.95, 0.88))
    # the yellow-green bulkhead with the way into the crew lock
    B = basis((X[2], 0, 0), (0, 0, 1), (0, 1, 0))
    f = Group("bulkhead")
    f.add(node.port(2 * W, 2 * W, "CREW LOCK", "FWD", "AFT", CE), mats=LIME)
    f.add(node.sleeve(0.12, CE + 0.012, 0.18, "khaki"), 0, 0, -0.08, res=0.3)
    node.stickers(f, [(-0.55 + i * 0.158, 0.76, 0.054) for i in range(8)], 6)
    f.add(gear.warning_panel("airlk"), -0.62, 0.90, 0.001, s=0.8)
    f.add(gear.fire_locker(0.2, 0.46, "airlk:pfe"), -0.88, -0.05, 0)
    f.add(gear.mask_locker(0.2, 0.46, "airlk:pba"), 0.88, -0.05, 0)
    f.add(gear.audio_unit("airlk"), 0.62, -0.86, 0.0)
    f.add(gear.smoke_detector(), -0.35, -0.9, 0)
    f.label("CAUTION\nVERIFY PRESSURE BEFORE OPENING", 0.0, -0.80, 0.0006, style="caution", h=0.012, w=0.34, hh=0.06)
    f.add(emergency_lamp(), 0.45, 0.91, 0.0)
    f.lamp(0.105, 0.03, 0.45, 0.91, 0.022, power=70, color=(1.0, 0.86, 0.6), layer="emergency")
    for q in range(4):
        f.add(handrail(0.546, "blue-anod"), M=euler(0, 0, q * 90) @ place(0, CE + 0.12, 0.002))
    g.add(f, M=B)


@part(res=0.7)
def _wall8(L, w):
    """One of the crew lock's eight walls: a panel between two stiffeners."""
    return plate(L, w, 0.004, 0.004, "white", 0.001).geo


def crew(x, a, r):
    """Frame of a crew lock wall: a = 0 is aft (+z), a quarter turn is overhead. Text on both sides reads upright."""
    n = Vector((0, -math.sin(a), -math.cos(a)))
    s = Vector((-1 if math.cos(a) > 0.01 else 1, 0, 0))
    return basis(Vector((x, 0, 0)) - n * r, s, n.cross(s))


def crew_lock(g):
    x0, x1 = X[2] + 0.004, OUT
    L, xm = x1 - x0, (x0 + x1) / 2
    w = 2 * RC * math.tan(math.pi / 8)
    ax = lambda a, r=RC: crew(xm, a, r)
    R = rng(4)
    for k in range(8):
        a = k * math.pi / 4
        M = ax(a)
        g.add(_wall8(round(L, 4), round(w + 0.01, 4)), M=M @ place(0, 0, -0.012))
        for j in range(2):
            p = panel(L / 2 - 0.05, w - 0.06, "sky" if k % 2 else "white", 0.004, 0.01, quarter, 0.3, 0.018)
            for _ in range(R.randint(0, 2)):
                stick(p, R, (-0.28, 0.28), (-0.2, 0.2), 0.004, 0.05, 0.05)
            if R.random() < 0.5:
                part_label(p, 0.2, -0.2, 0.0044)
            g.add(p, M=M @ place((j - 0.5) * L / 2, 0, -0.008))
        for j in (-1, 0, 1):
            g.add(box(0.035, w - 0.02, 0.028, "alu-bead", 0.003), M=M @ place(j * (L / 2 - 0.02), 0, -0.008))
    # both ends
    for x, s, e in ((x0, 1, CE), (x1, -1, EV)):
        M = basis((x, 0, 0), (0, 0, -s), (0, 1, 0))
        g.add(prism(circle(RC * 1.09, 48), 0.004, "lime-primer", c=0, side=False, z=-0.004, holes=[st.opening(e + 0.07, 0.2)]), M=M)
        for k in range(16):
            a = (k + 0.5) * math.pi / 8
            g.add(lv.cap_bolt(0.007), M=M @ place(math.cos(a) * 0.735, math.sin(a) * 0.735, 0))
        g.add(st.hatch_ring(e, "khaki"), M=M)
    V = basis((x1, 0, 0), (0, 0, 1), (0, 1, 0))
    d = Group()
    d.add(st.door("airlk:ev", "EV hatch", EV), mats={"white": "alu-bead"})
    for i, (t, y) in enumerate((("EV HATCH", 0.27), ("VACUUM BEYOND THIS POINT", 0.235))):
        d.label(t, 0.0, y, 0.0135, h=(0.024, 0.010)[i], color="#a01810")
    g.add(d, M=V @ place(0, 0, -0.03))
    g.add(node.sleeve(0.25, EV + 0.012, 0.18, "khaki"), M=V @ place(0, 0, -0.02), res=0.3)
    # the umbilical panel by the hatch: display, valves, four hoses
    P = ax(0) @ place(0.12, 0, 0.0)
    u = Group("uia")
    u.add(box(0.46, 0.34, 0.07, "alu-bead", 0.005, r=0.012))
    u.add(plate(0.21, 0.09, 0.005, 0.005, "black", 0.0014), -0.10, 0.105, 0.07)
    u.screen("uia", 0.19, 0.074, -0.10, 0.105, 0.0756)
    u.label("UMBILICAL INTERFACE ASSEMBLY", -0.06, 0.156, 0.0704, h=0.008)
    for i, (t, m) in enumerate((("O2 EMU 1", "red-paint"), ("O2 EMU 2", "red-paint"), ("H2O 1", "blue-anod"), ("H2O 2", "blue-anod"))):
        knob(u, f"airlk:uia:{i}", -0.17 + i * 0.085, 0.01, 0.07, t, 0.024, (0, 90), [0, 90], 0)
        u.label(t, -0.17 + i * 0.085, 0.046, 0.0704, h=0.0065)
        u.add(connector(0.022, 0.035), -0.17 + i * 0.085, -0.10, 0.07, mats={"alu-bead": m})
    for i, t in enumerate(("PWR EV-1", "PWR EV-2", "DEPRESS PUMP")):
        toggle(u, f"airlk:uia:sw{i}", 0.06 + i * 0.055, 0.11, 0.07, t.title(), guard=i == 2, on=i < 2)
        u.label(t, 0.06 + i * 0.055, 0.084, 0.0704, h=0.0042)
    g.add(u, M=P)
    p = lambda x, y, z: P @ Vector((x, y, z))
    # four umbilicals, down and under and up to where they are coiled on the other side
    Q = ax(math.pi) @ place(-0.28, -0.05, 0.02)
    for i in range(4):
        x, r = -0.17 + i * 0.085, 0.21 - 0.014 * i
        h = 7.28 - 0.055 * i
        run = [p(x, -0.10, 0.105), p(x, -0.13, 0.17), p(x + 0.02, -0.26, 0.17), (h + 0.02, -0.56, 0.42), (h, -0.715, 0.16), (h - 0.02, -0.72, -0.14), (h - 0.05, -0.60, -0.42), (h - 0.14, -0.40, -0.60)]
        turn = [Q @ Vector((math.cos(a) * r, math.sin(a) * r * 1.12, 0.028 + 0.045 * i + 0.012 * math.sin(a * 2 + i))) for a in [-0.9 + k * math.pi / 8 for k in range(20)]]
        g.add(unique(lv.umbilical(run + turn), "umbilical", 0.6))
        if i == 0:      # tied where they cross the floor
            g.add(strap([(h - 0.225, -0.725, 0.02), (h - 0.215, -0.69, 0.02), (h - 0.17, -0.684, 0.02), (h, -0.684, 0.02), (h + 0.045, -0.69, 0.02), (h + 0.055, -0.725, 0.02)], 0.035, [(-1, 0.1, 0), (-1, 0.8, 0), (0, 1, 0), (0, 1, 0), (1, 0.8, 0), (1, 0.1, 0)], "webbing", 0.0022))
        g.add(connector(0.022, 0.035), M=basis(turn[-1], (1, 0, 0), (turn[-1] - turn[-2]).cross(Vector((1, 0, 0)))) @ place(0, 0, 0, s=1.25))
    for a in (30, 150, 270):
        c = Vector((math.cos(math.radians(a)) * 0.205, math.sin(math.radians(a)) * 0.225, 0))
        o = c.normalized()
        g.add(strap([c - o * 0.055 + Vector((0, 0, 0.0)), c - o * 0.062 + Vector((0, 0, 0.10)), c - o * 0.03 + Vector((0, 0, 0.21)), c + o * 0.02 + Vector((0, 0, 0.21)), c + o * 0.048 + Vector((0, 0, 0.10)), c + o * 0.045], 0.03, [-o, -o, Vector((0, 0, 1)) - o * 0.4, Vector((0, 0, 1)) + o * 0.4, o, o], "webbing", 0.0022), M=Q)
    # lamps, rails, bags
    for s in (-1, 1):
        a = math.pi / 2 + s * math.pi / 4
        lamp(g, f"airlk:cl{(s + 3) // 2}", M=ax(a) @ place(-0.05 * s, 0, -0.004), L=0.46, w=0.16, power=8.0)
    for a, x in ((0.0, -0.50), (math.pi, 0.50), (math.pi * 1.25, 0.0), (math.pi * 1.75, 0.0), (math.pi / 2, 0.45)):
        g.add(handrail(0.546, "yellow-paint"), M=ax(a) @ place(x, 0.0, 0.0, rz=90 if abs(x) > 0.4 else 0))
    g.add(lv.bag(0.42, 0.25, 0.18, "nomex-blue", 9, tag="CREW LOCK BAG 2", contents="TRUSS CLAMPS"), M=ax(-math.pi / 2) @ place(-0.45, 0.0, 0.0, rz=6))
    g.add(lv.bag(0.36, 0.24, 0.16, "nomex", 10, tag="TRASH BAG  EVA", contents=""), M=ax(math.pi) @ place(0.42, -0.02, 0.0, rz=90))
    g.lamp(0.5, 0.5, M=basis((X[2] - 0.05, 0, 0), (0, 0, -1), (0, 1, 0)), power=0.3)


def corners(g):
    for i in range(2):
        u, L = MID(i), round(X[i + 1] - X[i] - 0.004, 4)
        for k in ("OL", "OR"):
            g.add(node.corner_over(f"airlk:{k}{i + 1}", L, i * 2 + (k == "OR") + 1, 8.5), M=at(k, u))
        for k in ("DL", "DR"):
            g.add(node.corner_deck(f"airlk:{k}{i + 1}", L, i * 2 + (k == "DR")), M=at(k, u))
        for k in ("OL", "OR", "DL", "DR"):
            g.add(lv.backing(L + 0.004), M=at(k, u))
            s = -1 if k[0] == "O" else 1
            g.add(handrail(1.054), M=at(k, u) @ place(0, s * (FACE / 2 - 0.018), 0.0035))


def lived_in(g):
    R = rng(21)
    # a laptop over the batteries, the long orange-red hose, white cables looped overhead
    p = Vector((4.70, 0.40, 0.62))
    M = basis(p, (-1, 0, 0), (0, 0.12, 1))
    g.add(gear.laptop("airlk:laptop", "proc", "PCS 12"), M=M)
    tray = M @ place(0, 0, -0.0102)
    g.add(gear.tray(), M=tray)
    foot = at("OR", 5.0) @ place(0, -(FACE / 2 - 0.018), 0.004)
    inv = foot.inverted()
    g.add(gear.arm([(0, 0, 0.02), inv @ Vector((4.92, 0.60, 0.80)), inv @ (tray @ gear.BALL)]), M=foot)
    k = M @ Vector((-0.175, 0.06, 0.011))
    g.add(cable([k, k + Vector((0.08, 0.02, 0)), (5.05, 0.58, 0.86), (5.14, 0.76, 0.88), (5.16, 0.86, 0.87)], 0.0034, "cable-black", tags=["PCS PWR W0312"], seed=3))
    g.add(duct([(2.97, -0.66, 0.62), (3.2, -0.74, 0.70), (3.7, -0.78, 0.79), (4.3, -0.76, 0.78), (4.9, -0.78, 0.79), (5.5, -0.75, 0.77), (6.0, -0.68, 0.64), (6.2, -0.56, 0.44), (6.28, -0.42, 0.38), (6.5, -0.42, 0.37), (6.8, -0.54, 0.46), (6.9, -0.60, 0.50)], 0.038, "duct-cloth", seg=12, pitch=0.032))
    lv.run(g, lambda u: at("OL", u), 3.1, 6.15, 4, seed=5)
    lv.run(g, lambda u: at("OR", u), 3.1, 6.15, 3, seed=6)
    for k, (a, b, n) in enumerate((((4.60, W, -0.6), (6.16, W, -0.5), 6), ((3.05, W, 0.60), (4.48, W, 0.66), 5))):
        g.add(loom(Vector(a), Vector(b), Vector((0, -1, 0)), Vector((0, -1, 0)), n, 0.16, 80 + k, flags=2))
    # overhead and underfoot: bags in every colour
    for side, u, x, y, w, h, d, m, tag, what, seed in (("O", 1, 0.25, -0.30, 0.42, 0.25, 0.18, "nomex-blue", "EVA BAG 4", "ORU TETHERS", 1), ("D", 1, -0.30, 0.34, 0.42, 0.25, 0.18, "nomex", "CTB 1.0  S/N 1266", "SUIT SPARES", 2),
                                                       ("D", 0, 0.32, -0.32, 0.42, 0.25, 0.18, "fabric-red", "LCVG  · HADDAD", "WASHED", 3), ("O", 0, -0.30, 0.32, 0.36, 0.22, 0.16, "nomex", "HELMET LENS KIT", "ANTI-FOG WIPES", 4)):
        g.add(lv.bag(w, h, d, m, seed, tag=tag, contents=what), M=on(side, MID(u)) @ place(x, y, 0.006, rz=R.uniform(-5, 5)))
    k = Group()
    sheet(k, -0.03, 0.42, 0.0044, 0.14, 0.19, 2, "EVA 84 · SUMMARY TIMELINE", 3)
    sheet(k, 0.02, 0.18, 0.0044, 0.13, 0.17, -3, "GLOVE INSPECTION", 5)
    k.add(soft.zipbag(0.15, 0.19, 1, "O-RINGS\nLUBE"), 0.0, -0.08, 0.012, rz=4)
    g.add(k, M=on("R", X[1] + 0.17))
    k = Group()
    node.pin_photo(k, 2, 0.0, 0.42, 0.0044, -3, 1.1)
    k.add(gear.tablet("proc", "blue-paint", "EVA TABLET"), 0.0, 0.18, 0.02, rz=90)
    k.add(lv.wipes("wipes-green"), 0.0, -0.08, 0.006, rz=88)
    g.add(k, M=on("L", X[1] + 0.17))
    k = Group()
    k.add(lv.tether_pile(1), 0.0, 0.40, 0.006, s=0.9)
    g.add(k, M=on("L", X[0] + 0.33))
    k = Group()
    k.add(node.pouches(0.34, 0.60, "nomex-blue", 4), 0.0, 0.20, 0.002)
    k.add(coil(0.10, 6, 0.005, "cable-white", 3), 0.0, -0.28, 0.02)
    g.add(k, M=on("R", X[1] - 0.21))
    for prop, M in (("driver", on("R", X[2] - 0.17) @ place(0, 0.30, 0.004)), ("wrench", on("R", X[2] - 0.17) @ place(0, 0.12, 0.004)), ("camera", on("L", X[2] - 0.17) @ place(0, 0.30, 0.004)), ("torch", on("L", X[2] - 0.17) @ place(0, 0.12, 0.004))):
        g.stow(prop, how="velcro", M=M)
        g.add(velcro(0.05, 0.05), M=M)
