"""Destiny. Six bays of racks round a 2.1 m aisle, from Unity (z = 4.15) forward to Harmony (z = 11.55), and the vestibule beyond.
The plan (which rack stands where) is layout.ts; the ids of what the station's systems use are the old ones."""
import math
from mathutils import Matrix, Vector
from kit import gear, racks, soft, structure as st
from kit.geo import basis, euler, place, tube
from kit.parts import *
from kit.scene import Group, rng, unique
from kit.structure import FACE, W, corner, wall

A0, A1, N = 4.15, 11.55, 6
PITCH = (A1 - A0) / N
TEXEL = 0.0055  # lightmap (m); the build takes the finest near this that fits SIZE
SIZE = 3072
WORN = True
ROOM = ((-W, -W, A0), (W, W, A1))
AIR = ((-0.98, -0.98, 4.2), (0.98, 0.98, 13.4))
CELL = 0.14

# Bays from aft to forward; D deck, O overhead, L port, R starboard: (kind, variant).
PLAN = [
    dict(D=("air", None), O=("avionics", "b"), L=("stowage", "b"), R=("express", 5)),
    dict(D=("stowage", "a"), O=("stowage", "d"), L=("avionics", "c"), R=("express", 1)),
    dict(D=("avionics", "a"), O=("power", None), L=("freezer", None), R=("soft", "c")),
    dict(D=("window", None), O=("stowage", "b"), L=("express", 3), R=("avionics", "c")),
    dict(D=("soft", "d"), O=("avionics", "a"), L=("glovebox", None), R=("express", 4)),
    dict(D=("stowage", "a"), O=("avionics", "b"), L=("express", 2), R=("avionics", "a")),
]
LETTER = dict(D="D", O="O", L="P", R="S")
# M-09 and systems.ts: these are the loads of RPCM LA1A3A, in order.
RPCS = [("LAB LIGHTS", "rpc:LA1A3A:0"), ("CDRA", "rpc:LA1A3A:1"), ("EXPRESS 2", "rpc:LA1A3A:2"), ("MSG", "rpc:LA1A3A:3")]


def build():
    g = Group("lab")
    R = rng(12)
    wires = []
    for i, bay in enumerate(PLAN):
        u = A0 + (i + 0.5) * PITCH
        no = N - i
        for side, (kind, var) in bay.items():
            id = f"lab:{LETTER[side]}{no}"
            k = {}
            if kind == "express":
                k["n"] = var
            elif var:
                k["variant"] = var
            if kind == "power":
                k["rpcs"] = RPCS
            M = wall(side, u)
            r = racks.rack(kind, id, f"LAB1{LETTER[side]}{no}", i * 4 + "DOLR".index(side), **k)
            # the open hatch hangs under the overhead of the two end bays
            g.add(r, M=M)
            wires += [M @ Vector(p) for p in getattr(r, "wire", [])]
        for k in ("OL", "OR"):
            g.add(st.standoff_over(f"lab:{k}{no}", PITCH - 0.004, i * 2 + (k == "OR")), M=corner(k, u))
        for k in ("DL", "DR"):
            g.add(st.standoff_deck(f"lab:{k}{no}", PITCH - 0.004, i * 2 + (k == "DR")), M=corner(k, u))
    gw = PITCH - racks.W
    for i in range(N + 1):
        z = A0 + i * PITCH
        for s, side in enumerate("DOLR"):
            if 0 < i < N:
                g.add(st.gap(racks.H, round(gw, 4), i * 4 + s), M=wall(side, z))
            else:
                e = 1 if i == 0 else -1
                g.add(st.gap(racks.H, round(gw / 2, 4), i * 4 + s, "panel"), M=wall(side, z + e * gw / 4))
    aft = st.bulkhead("lab:aft", "TO NOD 1", 1)
    fwd = st.bulkhead("lab:fwd", "TO NOD 2", 0)
    MA = basis((0, 0, A0), (1, 0, 0), (0, 1, 0))
    MF = basis((0, 0, A1), (-1, 0, 0), (0, 1, 0))
    g.add(aft, M=MA)
    g.add(fwd, M=MF)
    g.control("hatch:lab-aft", "door", st.door("hatch:lab-aft", "Destiny aft"), M=MA, motion="slide", range=(0, 1), value=0, label="Destiny aft", baked=st.hatch_open(MA))
    g.control("hatch:lab-fwd", "door", st.door("hatch:lab-fwd", "Destiny forward"), M=MF, motion="slide", range=(0, 1), value=0, label="Destiny forward", baked=st.hatch_open(MF))
    V = 13.45 - A1 - 0.09
    g.add(st.vestibule(V, 2), M=Matrix.Translation((0, 0, A1 + 0.09)))
    # light that comes in from the neighbours, and the Earth in the window
    g.lamp(1.0, 1.0, M=basis((0, 0, A0 - 0.12), (1, 0, 0), (0, 1, 0)), power=0.75, color=(1, 0.98, 0.94))
    g.lamp(1.0, 1.0, M=basis((0, 0, 13.45), (-1, 0, 0), (0, 1, 0)), power=0.8, color=(1, 0.98, 0.94))
    zw = A0 + 3.5 * PITCH
    g.lamp(0.46, 0.46, M=wall("D", zw) @ place(0, 0, -0.33), power=3.2, color=(0.62, 0.79, 1.0), layer="day")

    rails(g)
    clutter(g, R, wires)
    points(g, zw)
    return g


def rails(g):
    for i in range(N):
        u = A0 + (i + 0.5) * PITCH
        for k in ("OL", "OR", "DL", "DR"):
            s = -1 if k[0] == "O" else 1
            g.add(handrail(1.054 if (i + len(k)) % 3 else 0.546), M=corner(k, u) @ place(0, s * (FACE / 2 - 0.018), 0.0035))
        # up the racks' posts
        for side, x in (("L", 1), ("R", -1)):
            if (i + (side == "R")) % 2 == 0:
                g.add(handrail(0.546), M=wall(side, u) @ place(x * (racks.W / 2 - 0.021), 0.12, 0.0045, rz=90))
    # foot rails across the deck
    for z in (A0 + PITCH, A0 + 3 * PITCH, A0 + 4 * PITCH, A0 + 5 * PITCH):
        for x in (-0.36, 0.36):
            g.add(handrail(0.546, "blue-anod"), M=wall("D", z) @ place(0, x, 0, rz=90))


def clutter(g, R, wires):
    """What makes it lived in: laptops on arms, cables looped from rack to rack, a duct, bags, notes, tape."""
    # every cable ends in a connector: a third of the racks' are kept for what hangs from the overhead
    spare = [p for k, p in enumerate(wires) if k % 3 == 0]

    def take(q):
        p = min(spare, key=lambda p: (p - Vector(q)).length)
        spare.remove(p)
        return p, inward(p)
    # two laptops, where the old ones were
    for id, at, side, page, tag in (("lab:laptop:6", (0.66, 0.36, 9.4), 1, "eps", "PCS 2"), ("lab:laptop:7", (-0.66, 0.36, 6.0), -1, "eclss", "PCS 5")):
        M = basis(at, (0, 0, side), (side, 0.12, 0))
        # right = along the aisle, up (away from you) = into the wall: the keyboard is level, the lid stands at the wall side
        g.add(gear.laptop(id, page, tag), M=M)
        tray = M @ place(0, 0, -0.0102)
        g.add(gear.tray(), M=tray)
        foot = corner("DR" if side > 0 else "DL", at[2] + 0.2) @ place(0, FACE / 2 - 0.02, 0.004)
        f = foot.translation
        mid = Vector((side * 0.80, -0.22, at[2] + 0.30))
        end = tray @ gear.BALL
        inv = foot.inverted()
        g.add(gear.arm([(0, 0, 0.02), inv @ mid, inv @ end]), M=foot)
        k = M @ Vector((-0.175, 0.06, 0.011))
        out = M.to_3x3() @ Vector((-1, 0, 0))
        g.add(cable([k + out * 0.004, k + out * 0.09 + Vector((0, 0.02, 0)), Vector((side * 0.84, 0.30, at[2] + side * -0.34)), Vector((side * 0.93, 0.56, at[2] - side * 0.5)), Vector((side * 0.90, 0.82, at[2] - side * 0.56)), Vector((side * 0.88, 0.905, at[2] - side * 0.62))], 0.0034, "cable-black", tags=["PCS PWR W0421"], seed=3 + side))
        k = M @ Vector((0.175, 0.085, 0.011))
        q, n = take(k + Vector((side * 0.3, -0.2, side * 0.3)))
        g.add(cable([k - out * 0.004, k - out * 0.12 + Vector((0, 0.05, 0)), (k + q) / 2 + Vector((-side * 0.10, 0.03, 0)), q + n * 0.06, q], 0.0028, "cable-blue", tags=["ETH 07"], seed=5 + side))
    # rack to rack
    P = sorted((p for k, p in enumerate(wires) if k % 3), key=lambda p: (round(p.x), p.z))
    mats = ["cable-white", "cable-white", "cable-grey", "cable-black", "cable-white", "cable-blue", "cable-orange"]
    n = 0
    for a, b in zip(P[::2], P[1::2]):
        d = (b - a).length
        if d > 1.9 or d < 0.03:
            continue
        na, nb = inward(a), inward(b)
        m = (a + b) / 2 + (na + nb) * (0.05 + 0.10 * R.random()) + Vector((R.uniform(-0.1, 0.1), R.uniform(-0.14, 0.14), R.uniform(-0.1, 0.1)))
        g.add(cable([a, a + na * 0.05, a * 0.7 + m * 0.3 + na * 0.05, m, b * 0.7 + m * 0.3 + nb * 0.05, b + nb * 0.05, b], R.choice((0.0032, 0.004, 0.0048)), mats[n % len(mats)], ends=(True, True), tags=[f"W{R.randint(100, 999)} P{R.randint(1, 9)}"] if n % 2 == 0 else None, seed=n))
        n += 1
    # long runs under the overhead standoffs, tied to the rails
    for s in (-1, 1):
        x = s * 0.745
        for k in range(3):
            pts = []
            z = A0 + 0.15
            while z < A1 - 0.1:
                pts.append((x + R.uniform(-0.03, 0.03), 0.925 + R.uniform(-0.02, 0.012) - 0.012 * k, z))
                z += R.uniform(0.35, 0.62)
            g.add(cable(pts, (0.0042, 0.0033, 0.005)[k], ("cable-white", "cable-blue", "cable-black")[k], tags=[f"W{R.randint(100, 999)}", f"LAN {k + 1}"], seed=20 + k * 3 + s))
    # looms: along the overhead edge of both standoffs (clear of the lamps), and down the strips between racks to outlet boxes
    for k in ("OL", "OR"):
        for i in range(N):
            z = A0 + i * PITCH + 0.06
            C = corner(k, z + PITCH / 2 - 0.03)
            n = C.to_3x3() @ Vector((0, -0.3, 1))
            y = FACE / 2 - 0.055
            x = PITCH / 2 - 0.03
            g.add(loom(C @ Vector((-x, y, 0.012)), C @ Vector((x, y, 0.012)), n, n, 5 + (i * 3 + (k == "OR")) % 4, 0.03, i * 2 + (k == "OR"), flags=1))
    for k, (side, i, y, m, title) in enumerate((("R", 1, 0.02, 7, "PAYLOAD ETHERNET 2"), ("R", 4, -0.10, 8, "28 V DISTRIBUTION"), ("L", 3, 0.05, 7, "SENSOR MUX 1"), ("L", 5, 0.12, 6, "VIDEO MATRIX"), ("L", 1, -0.2, 6, "AIR DATA 3"), ("R", 3, -0.3, 5, "ACCEL HEAD 2"))):
        F = wall(side, A0 + i * PITCH) @ place(0, y, -0.008)
        n = F.to_3x3() @ Vector((0, 0, 1))
        g.add(gear.small_box(0.15, 0.24, 0.06, ("blue-paint", "alu-cast", "black", "white")[k % 4], title, 30 + k, 0), M=F)
        at = [F.to_3x3() @ Vector((-0.051 + 0.034 * (j % 4), -0.045 - 0.036 * (j // 4), 0.06)) for j in range(8)]
        g.add(loom(F @ Vector((0, 0.95 - y, -0.03)), F.translation, n, n, m, 0.05, 40 + k, plugs=at, via=F @ Vector((0, 0.33, 0.035))))
    # drops from the overhead run to racks
    for k in range(min(14, len(spare))):
        q, n = take((R.choice((-1, 1)), 0.2, R.uniform(A0, A1)))
        s = 1 if q.x > 0 else -1
        if abs(q.x) < 0.7:
            continue
        # out of the loom, over the standoff where two bays meet (beside the lamps)
        i = min(range(1, N), key=lambda i: abs(A0 + i * PITCH - q.z - R.uniform(-0.3, 0.3)))
        z = A0 + i * PITCH
        C = corner("OR" if s > 0 else "OL", z)
        d = 0.16 if (C.to_3x3() @ Vector((1, 0, 0))).z * (q.z - z) < 0 else -0.16
        g.add(cable([C @ Vector((d, FACE / 2 - 0.055, 0.012)), C @ Vector((d / 3, FACE / 2 - 0.058, 0.02)), C @ Vector((0, FACE / 4 - 0.02, 0.022)), C @ Vector((0, 0.02 - FACE / 2, 0.02)), (s * (0.95 - R.uniform(0, 0.05)), 0.45, z + (q.z - z) * 0.3), (s * (0.95 - R.uniform(0, 0.12)), (q.y + 0.5) / 2, z + (q.z - z) * 0.75), q + n * 0.07 + Vector((0, 0.03, 0)), q + n * 0.04, q],
                    R.choice((0.0024, 0.0032, 0.004)), R.choice(mats), ends=(False, True), tags=[f"W{R.randint(1000, 9999)}"] if k % 2 else None, seed=60 + k))
    for k, (side, u, x, y) in enumerate((("L", 0, 0.32, 0.2), ("R", 1, -0.42, 0.52), ("L", 3, -0.45, -0.1), ("R", 4, 0.44, 0.1), ("O", 2, 0.3, -0.4), ("R", 5, 0.1, 0.3))):
        g.add(coil(R.uniform(0.065, 0.1), R.randint(4, 6), R.choice((0.0028, 0.0035)), R.choice(mats), k), M=wall(side, A0 + (u + 0.5) * PITCH) @ place(x, y, 0.02, rz=R.uniform(0, 90)))
    # the big orange duct from the port beside the aft hatchway along the deck corner, clear of the hatch
    g.add(duct([(0.77, -0.54, A0 + 0.004), (0.77, -0.54, A0 + 0.09), (0.76, -0.57, A0 + 0.3), (0.76, -0.68, A0 + 0.75), (0.77, -0.73, 5.5), (0.78, -0.74, 6.1), (0.77, -0.73, 6.7), (0.86, -0.84, 7.1)], 0.058, "duct"))
    # bags strapped where nobody needs to pass
    g.add(soft.bag(0.42, 0.25, 0.22, "nomex", 1, tag="CTB 1.0  S/N 1309", contents="SAMPLES · RETURN"), M=wall("D", A0 + 5.5 * PITCH) @ place(-0.2, 0.3, 0.004, rz=4))
    g.add(soft.bag(0.40, 0.24, 0.12, "nomex", 2, tag="CTB 0.5  S/N 0877", contents="CREW PREFERENCE"), M=wall("L", A0 + 0.5 * PITCH) @ place(0.1, -0.52, 0.006, rz=-3))
    g.add(soft.bag(0.36, 0.22, 0.16, "nomex-blue", 3, tag="IFM TOOLS  2", contents="TORQUE WRENCHES", web="webbing"), M=wall("R", A0 + 3.5 * PITCH) @ place(-0.2, 0.52, 0.004, rz=2))
    for k, (side, u, x, y, t) in enumerate((("R", 1, 0.3, 0.02, "HARDWARE KIT\nP/N 97M55830"), ("L", 3, 0.34, 0.33, "FUSES 5 A · 10 A"), ("R", 4, -0.3, -0.05, "SWABS\nLOT 0471"), ("L", 5, -0.2, 0.05, "SAMPLE TUBES"))):
        g.add(soft.zipbag(0.15, 0.19, k, t), M=wall(side, A0 + (u + 0.5) * PITCH) @ place(x, y, 0.022, rz=R.uniform(-9, 9)))
    # notes and pages
    for k, (side, u, x, y, t) in enumerate((("R", 5, -0.2, 0.2, "MSG OPS · STEP LIST"), ("L", 1, 0.25, 0.0, "LOOP A CONFIG"), ("R", 0, 0.12, 0.33, "EXPRESS CUE CARD"), ("L", 5, 0.2, 0.33, "SAMPLE LOG"), ("D", 1, 0.2, 0.3, "STOWAGE NOTE"))):
        sheet(g_at(g, wall(side, A0 + (u + 0.5) * PITCH)), x, y, 0.016, 0.13, 0.17, R.uniform(-5, 5), t, k)
    # a tablet on the starboard rail, small boxes on the seat tracks
    g.add(gear.tablet("proc"), M=wall("R", A0 + 2 * PITCH) @ place(0.0, 0.16, 0.05, rx=-12, rz=1.5))
    g.add(gear.small_box(0.18, 0.12, 0.07, "blue-paint", "VIDEO SPLITTER 2", 2), M=corner("OR", A0 + 2.02 * PITCH) @ place(0, -0.03, 0.0))
    g.add(gear.small_box(0.13, 0.1, 0.05, "plastic-white", "WLAN AP 3", 7, 2), M=corner("OL", A0 + 4.02 * PITCH) @ place(0, 0.03, 0.0))
    g.add(gear.small_box(0.16, 0.2, 0.09, "green", "28 V CONVERTER", 9, 3), M=wall("L", A0 + 2 * PITCH) @ place(0.0, -0.3, 0.0))
    g.add(gear.small_box(0.14, 0.1, 0.06, "black", "USB HUB 4", 11, 3), M=wall("R", A0 + 4 * PITCH) @ place(0.0, 0.34, 0.0))
    # where the props' builder can put things
    for prop, side, u, x, y, how in (("torch", "R", 2.0, 0.05, -0.12, "velcro"), ("camera", "L", 4.0, 0.0, 0.05, "velcro"), ("pen", "R", 5.0, 0.04, 0.0, "clip"), ("driver", "R", 3.0, -0.03, 0.1, "clip"), ("pouch", "L", 1.0, 0.0, 0.0, "velcro"), ("notebook", "R", 1.0, 0.0, 0.1, "bag")):
        M = wall(side, A0 + u * PITCH)
        g.stow(prop, how=how, M=M @ place(x, y, 0.004))
        g.add(velcro(0.05, 0.05, "velcro"), M=M @ place(x, y, -0.008))


def g_at(g, M):
    k = Group()
    g.add(k, M=M)
    return k


def inward(p):
    """Which way the free air is from a point near a wall."""
    v = Vector((-p.x, 0, 0)) if abs(p.x) > abs(p.y) else Vector((0, -p.y, 0))
    return v.normalized()


def points(g, zw):
    """What F finds, with the ids the systems and mission M-09 know."""
    at = lambda side, i, d=0.55: wall(side, A0 + (i + 0.5) * PITCH) @ Vector((0, 0, d))
    g.point("lab:cdra:0", "cdra", "CDRA · CO₂ removal", at("D", 0))
    g.point("lab:eps:1", "eps", "RPCM panel", at("O", 2))
    g.point("lab:melfi:2", "melfi", "MELFI freezer", at("L", 2))
    g.point("lab:window:3", "window", "Window", at("D", 3, 0.52))
    g.point("lab:worf:4", "worf", "Nadir window", at("D", 3))
    g.point("lab:msg:5", "msg", "Glovebox", at("L", 4))
    g.point("lab:laptop:6", "laptop", "PCS laptop", (0.18, 0.34, 9.4))
    g.point("lab:laptop:7", "laptop", "PCS laptop", (-0.18, 0.34, 6.0))
