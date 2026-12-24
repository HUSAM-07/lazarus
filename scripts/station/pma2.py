"""PMA-2, the docking adapter: the first thing you see aboard. From Harmony's tunnel (z = 20.65) forward to the port where the Lazarus is
docked (z = 23): a bare grey cone leaning to one side, colder and dimmer than the rest, so that Harmony's light ahead draws you in."""
import math
import numpy as np
from mathutils import Matrix, Vector
from kit import gear, node, soft, structure as st
from kit.geo import Geo, basis, box, circle, euler, lathe, place, prism, rect, strap, tube
from kit.parts import *
from kit.scene import Group, rng, unique
from kit.structure import E, opening
from nod2 import HOSE, WIRES

Z0, Z1 = 20.65, 23.0
WIDE, NARROW = (0.0, 0.13, 1.06), (0.0, -0.02, 0.77)   # (x, y, radius) at either end of the cone
CA, CB = Z0 + 0.10, 22.78
TEXEL = 0.005
SIZE = 2048
ROOM = ((-0.8, -0.8, Z0), (0.8, 0.9, 22.9))
AIR = ((-0.72, -0.72, 20.6), (0.72, 0.86, 22.95))
CELL = 0.14
C = node.Cone(CA, WIDE, CB, NARROW)


def build():
    g = Group("pma2")
    R = rng(21)
    shell(g)
    dock(g)
    blankets(g, R)
    fittings(g, R)
    g.point("ida", "ida", "Hatch to the Lazarus", (0, 0, 22.5))
    return g


@part(res=0.7)
def _end(r, cy):
    """The flat ring between the square hatchway and the round shell."""
    return prism(circle(r, 64, 0, cy), 0.01, "pma", c=0, side=False, holes=[opening(E + 0.1, 0.3)], hole_depth=0.06)


def shell(g):
    g.add(unique(C.skin(-180, 180, CA - 0.1, CB, 64, 8, "pma"), "cone", 1.0))
    # Harmony's side: the frame you leave by, olive again, its two red seals.
    M = Matrix.Translation((0, 0, Z0 + 0.05))
    g.add(_end(1.09, WIDE[1]), M=M)
    g.add(node._olive(E), M=M)
    for i in range(4):
        for k in (-1, 0, 1):
            g.add(screw(0.0055), M=M @ euler(0, 0, i * 90) @ place(k * 0.24, E + 0.083, -0.032))
        q = euler(0, 0, i * 90)
        n, t = q.to_3x3() @ Vector((0, 1, 0)), q.to_3x3() @ Vector((1, 0, 0))
        p = n * (E + 0.09) + Vector((0, 0, Z0 + 0.04))
        g.handhold(p - t * 0.3, p + t * 0.3, 0.014, -n * 0.7 + Vector((0, 0, 0.7)), "edge")
    for z in (20.98, 21.62, 22.26):
        x, y, r = C.circle(z)
        g.add(node.hoop(round(float(r), 4), 0.032, 0.034), float(x), float(y), z)
    # stringers between the frames, and the seams of the shell's plates
    for i in range(8):
        a = i * 45 + 22.5
        for z0, z1 in ((21.01, 21.59), (21.65, 22.23)):
            g.add(box(round(z1 - z0, 4), 0.026, 0.018, "pma", 0.003), M=C.at(a, (z0 + z1) / 2, 0.0))
    for a in (0, 90, 180, 270):
        for z in (21.3, 21.94):
            for s in (-1, 1):
                g.add(rivet(0.005, "pma"), M=C.at(a + s * 7, z, 0.0))


def dock(g):
    """The end where ships dock: flange, guide petals, hooks, seals; then the Lazarus' own hatch."""
    z = CB + 0.02
    D = Matrix.Translation((0, NARROW[1], z)) @ euler(0, 180, 0)       # looks back into the adapter
    d = Group("dock")
    r = 0.43
    d.add(node.dock_ring(r, 0.80))
    for i in range(3):
        a = 90 + i * 120
        M = euler(0, 0, a - 90) @ place(0, r + 0.14, 0.004, rx=52)
        d.add(node.petal(), M=M)
    for i in range(12):
        a = i * 30 + 15
        d.add(node.dock_hook(), M=euler(0, 0, a - 90) @ place(0, r + 0.105, -0.046))
        d.label(str(i + 1), 0, 0, M=euler(0, 0, a - 90) @ place(0.055, r + 0.16, 0.0006), h=0.011)
    for i in range(6):
        a = i * 60 + 45
        d.add(connector(0.02, 0.04, "alu-bead") if i % 2 else dust_cap(0.02), M=euler(0, 0, a - 90) @ place(0, r + 0.225, 0.0))
    d.label("CAUTION\nPINCH POINT · KEEP HANDS CLEAR", 0, 0, M=euler(0, 0, 50) @ place(0, r + 0.225, 0.0006), style="caution", h=0.011, w=0.17, hh=0.05)
    d.label("CAUTION\nSEAL SURFACE · DO NOT TOUCH", 0, 0, M=euler(0, 0, -62) @ place(0, r + 0.225, 0.0006), style="caution", h=0.011, w=0.17, hh=0.05)
    # our ship
    h = Group("lazarus")
    h.add(node.round_hatch(r - 0.012))
    h.add(node.eyelet_window(0.075), 0, 0.17, 0.034)
    h.label("LAZARUS", 0, 0.0, 0.0475, h=0.045, color="#22303c")
    h.label("PRESS TO TALK · KNOCK BEFORE OPENING", 0, -0.045, 0.0475, h=0.008)
    h.add(pull(0.17, 0.05, 0.008, "blue-anod"), -0.21, -0.02, 0.036, rz=90)
    h.add(st._gearbox(), 0.0, -0.18, 0.03, s=0.8)
    h.control("pma2:lazarus:crank", "crank", st._crank(), 0, -0.18, 0.078, axis=(0, 0, -1), range=(0, 360), value=0, shape="wrap", at=(0.155, 0, 0.06), out=(0, 0, 1), along=(0, 0, 1),
              radius=0.0155, label="Lazarus hatch crank", use="ida")
    h.add(st._mpev(), 0.21, 0.02, 0.026, s=0.7)
    h.label("EQUALISE", 0.21, -0.03, 0.036, h=0.009)
    h.label("OPEN ↺", 0.12, -0.265, 0.034, h=0.013, color="#1d4f88")
    d.add(h, 0, 0, -0.27)
    g.add(d, M=D)
    # the port's own hatch, swung in and tied back to starboard, its target still on it
    M = basis((0.655, 0.0, 22.18), (0, 0.0, 1), (0, 1, 0))
    if (M.to_3x3() @ Vector((0, 0, 1))).x > 0:
        M = basis((0.655, 0.0, 22.18), (0, 0.0, -1), (0, 1, 0))
    k = Group("port hatch")
    k.add(node.round_hatch(0.40), mats={"white": "pma"})
    k.add(prism(circle(0.40, 48), 0.03, "alu-cast", c=0.002, z=-0.06, back=True), res=0.4)
    k.add(node.eyelet_window(0.07), 0, 0.0, 0.043)
    k.add(node.dock_target(0.085), 0.0, 0.235, 0.032)
    k.add(pull(0.2, 0.055, 0.008, "steel"), 0, -0.2, 0.034)
    for i in range(6):
        a = math.radians(i * 60 + 30)
        k.add(st.roller(), math.cos(a) * 0.365, math.sin(a) * 0.365, 0.024, rz=i * 60 + 30, s=0.8)
    k.label("DOCKING PORT HATCH\nSTOW POSITION", 0, -0.305, 0.031, h=0.009)
    g.add(k, M=M)
    g.add(node._swing(0.2), M=M @ place(-0.40 if (M.to_3x3() @ Vector((1, 0, 0))).z < 0 else 0.40, 0, 0.0))
    for y in (-0.30, 0.30):
        a = math.degrees(math.asin(y / 0.86))
        e0, e1 = tuple(C.p([a], [21.70], 0.004)[0]), tuple(C.p([a], [22.60], 0.004)[0])
        g.add(strap([e0, (0.665, y * 0.98, 21.91), (0.612, y * 0.97, 22.0), (0.606, y * 0.96, 22.18), (0.612, y * 0.97, 22.36), (0.66, y * 0.98, 22.45), e1], 0.026, (-1, 0, 0), "webbing", 0.002))
        for e, z in ((e0, 21.70), (e1, 22.60)):
            g.add(box(0.05, 0.04, 0.008, "alu-bead", 0.002), M=C.at(a, z, 0.0))


def blankets(g, R):
    """Quilted insulation strapped to the shell: the cold side, between the frames."""
    for a0, a1, z0, z1, s in ((100, 152, 21.02, 21.58, 0), (158, 204, 21.02, 21.58, 1), (28, 80, 21.02, 21.58, 2), (112, 158, 21.67, 22.22, 3), (172, 214, 21.67, 22.22, 4)):
        g.add(unique(C.skin(a0, a1, z0, z1, 28, 20, "nomex", 0.02, 0.026, (3, 2), s), "blanket", 0.8))
        r = C.circle((z0 + z1) / 2)[2]
        for a in (a0, a1):
            g.add(strap([tuple(C.p([a], [z], 0.004)[0]) for z in np.linspace(z0, z1, 4)], 0.03, tuple(C.at(a, (z0 + z1) / 2).to_3x3() @ Vector((0, 0, 1))), "tape-grey", 0.0012, smooth=False))
        for z in (z0 + 0.02, z1 - 0.02):
            q = np.linspace(a0, a1, 9)
            g.add(strap([tuple(C.p([a], [z], 0.008)[0]) for a in q], 0.03, [tuple(C.at(a, z).to_3x3() @ Vector((0, 0, 1))) for a in q], "webbing", 0.0016, smooth=False))
        for a in (a0 + 3, (a0 + a1) / 2, a1 - 3):
            for z in (z0 + 0.02, z1 - 0.02):
                g.add(soft.snap(), M=C.at(a, z, 0.0095))
        g.label("MLI BLANKET  " + str(41 + s), 0, 0, M=C.at((a0 + a1) / 2, z0 + 0.02, 0.0105) @ euler(0, 0, 90), h=0.007)


def fittings(g, R):
    p = lambda a, z, l: tuple(C.p([a], [z], l)[0])
    # Two lamps, cold and not strong: the light comes from Harmony.
    lamp(g, "pma2:lamp:1", M=C.at(62, 21.94, 0.02), L=0.42, w=0.15, power=2.3, color=(0.82, 0.91, 1.0))
    lamp(g, "pma2:lamp:2", M=C.at(90, 21.3, 0.02), L=0.42, w=0.15, power=2.3, color=(0.82, 0.91, 1.0))
    g.lamp(1.0, 1.0, M=basis((0, 0, Z0 - 0.02), (1, 0, 0), (0, 1, 0)), power=1.5, color=(1, 0.975, 0.93))
    # rails you come in along
    for a, z, L in ((-28, 21.3, 0.546), (208, 21.94, 0.546), (150, 22.45, 0.216), (28, 21.3, 0.546), (-62, 21.94, 0.546), (232, 21.3, 0.546)):
        g.add(handrail(L), M=C.at(a, z, 0.02 if L > 0.3 else 0.0))
        for s in (-1, 1):
            g.add(box(0.06, 0.05, 0.02, "alu-bead", 0.003), M=C.at(a, z, 0.0) @ place(s * (L / 2 - 0.014), 0, 0))
    # The air hose lies along the deck to the port, a cable bundle beside it goes up to the connectors of the ring.
    hx, hy = HOSE
    g.add(duct([(hx, hy, Z0), (hx, hy, Z0 + 0.09), (hx - 0.03, hy - 0.03, Z0 + 0.2), p(236, 21.05, 0.10), p(243, 21.45, 0.066), p(247, 21.9, 0.066), p(246, 22.3, 0.07), p(244, 22.56, 0.10), (-0.24, -0.62, 22.70)], 0.054, "duct-white", seg=14, pitch=0.026))
    hx, hy = WIRES
    k = lambda i, r=0.655: (Matrix.Translation((0, NARROW[1], CB + 0.02)) @ euler(0, 180, 0) @ euler(0, 0, i * 60 + 45 - 90) @ place(0, r, 0.04)).translation
    g.add(bundle([(hx, hy, Z0), (hx, hy, Z0 + 0.12), (hx + 0.04, hy - 0.05, Z0 + 0.24), p(-46, 21.05, 0.06), p(-50, 21.5, 0.05), p(-49, 22.0, 0.05), p(-46, 22.35, 0.05)], 7, 0.022, 81, tie=0.24))
    for n, i in enumerate((1, 3, 5)):
        e = k(i)
        a = math.degrees(math.atan2(e.y - NARROW[1], e.x))
        way = [p(-46 + n * 1.5, 22.33, 0.05)]
        aa = -46.0
        d = ((a - aa + 180) % 360) - 180
        for q in (0.33, 0.66, 1.0):
            way.append(p(aa + d * q, 22.42 + 0.06 * q, 0.035 + 0.012 * n))
        g.add(cable([*way, (e.x * 0.985, e.y * 0.985, e.z - 0.14), (e.x, e.y, e.z - 0.05), tuple(e)], 0.0055 - n * 0.0008, ("cable-white", "cable-black", "cable-white")[n], ends=(False, True), tags=[f"P{12 + n} · RING"], seed=90 + n))
    # Power for the ring's motors, up over the port side in a white sleeve, clamped to every frame.
    q = [p(128, 20.98 - 0.12, 0.012), p(128, 21.0, 0.05), p(127, 21.3, 0.045), p(127, 21.62, 0.05), p(127, 21.95, 0.045), p(126, 22.26, 0.05), p(124, 22.55, 0.03)]
    g.add(unique(tube(q, 0.019, "duct-white", 12, turn=8), "sleeve", 0.7))
    for z in (21.0, 21.62, 22.26):
        g.add(tie_ring(0.022, "steel-dark"), M=basis(p(127.2, z, 0.05), (0, 1, 0), (1, 0, 0)))
    for k in range(3):
        a = 118 + k * 8
        g.add(cable([p(124, 22.53, 0.03), p(122 + k * 2, 22.62, 0.035 + 0.01 * k), p(a, 22.69, 0.055), p(a, 22.70, 0.04)], 0.0052, ("cable-grey", "cable-white", "cable-orange")[k], ends=(False, True), seed=70 + k))
        g.add(connector(0.0135), M=C.at(a, 22.70, 0.0))
    # Bags on their way to somebody, bungeed down.
    for a, z, s, tag, c, w, h, d in ((-88, 21.3, 0, "CTB 1.0  S/N 1035", "TO NOD 2 · FOOD", 0.42, 0.25, 0.18), (182, 22.02, 4, "CTB 0.5  S/N 1053", "RETURN · SAMPLES", 0.34, 0.22, 0.13), (-82, 21.93, 1, "CTB 1.0  S/N 1077", "RETURN · TRASH", 0.42, 0.34, 0.15)):
        M = C.at(a, z, 0.03) @ euler(0, 0, 3 - s)
        g.add(soft.bag(w, h, d, "nomex", s + 1, tag=tag, contents=c), M=M)
        for x in (-w * 0.39, w * 0.39):
            g.add(node.hold_down(x, w, h, d, "nomex", s + 1, lift=0.005 if s == 4 else 0.03, bend=1.0), M=M)
    # stencils
    for t, a, z, h in (("← TO NOD 2", 20, 21.3, 0.05), ("PORT", 176, 22.60, 0.032), ("STBD", 40, 22.60, 0.032), ("S1-07", 214, 21.45, 0.02), ("PMA 2  ·  P/N 683-50310", 155, 21.12, 0.014)):
        C.stencil(g, t, a, z, h)
    for t, a, z, h in (("PMA 2", 90, 22.44, 0.045), ("DECK", 280, 22.44, 0.03)):
        C.write(g, t, a, z, h)
    for a, z, t in ((-3, 21.14, "CAUTION\nCOLD SURFACE\nWEAR GLOVES"), (164, 22.45, "CAUTION\nDOCKED VEHICLE BEYOND\nCHECK ΔP BEFORE OPENING")):
        g.label(t, 0, 0, M=C.at(a, z, 0.0016) @ euler(0, 0, 180 if 90 < a < 270 else 0), style="caution", h=0.0105, w=0.175, hh=0.075)
    sheet(node.g_in(g, C.at(-10, 21.42, 0.004)), 0, 0, 0, 0.13, 0.17, 2, "HATCH OPS · ARRIVAL", 6)
    # small gear between the frames: a pressure gauge, a lit switch box, the vestibule's valve
    b = gear.small_box(0.16, 0.12, 0.06, "grey", "HEATER CTL  2A", 5, 2)
    g.add(b, M=C.at(146, 22.44, 0.0) @ euler(0, 0, 180))
    g.add(gauge("VESTIBULE", "psia"), M=C.at(13, 21.52, 0.0))
    # a hand-held camera's bracket, and a light on an arm for whoever works at the seals
    F = C.at(34, 21.62, 0.036)
    inv = F.inverted()
    a, b = Vector(p(36, 21.86, 0.28)), Vector(p(52, 22.14, 0.26))
    g.add(gear.arm([(0, 0, 0.02), inv @ a, inv @ b]), M=F)
    H = basis(b + Vector((0, 0.0, 0.05)), (1, 0, 0), (0, 0.8, -0.6))
    if (H.to_3x3() @ Vector((0, 0, 1))).z < 0:
        H = H @ euler(0, 180, 0)
    g.add(box(0.15, 0.075, 0.035, "black", 0.004, back=True, r=0.008), M=H)
    for k in (-1, 0, 1):
        g.add(lathe([(0.019, 0.035), (0.019, 0.038), (0.016, 0.039), (0.014, 0.036), (0, 0.035)], "lens", 16), M=H @ place(k * 0.045, 0, 0))
    g.add(cable([tuple(H @ Vector((0.075, 0, 0.015))), tuple(H @ Vector((0.13, 0, 0.0))), p(24, 22.1, 0.10), p(18, 21.75, 0.03), p(22, 21.60, 0.05), p(24, 21.45, 0.05)], 0.0034, "cable-black", ends=(True, True), seed=4))
    g.add(connector(0.0135), M=C.at(24, 21.45, 0.0))
    # somebody's bell, rung for every crew that comes and goes
    g.add(node.bell(), M=Matrix.Translation(Vector(p(47, 21.62, 0.16))) @ euler(-90, 0, 0))
    g.add(strap([p(47, 21.62, 0.03), p(47, 21.62, 0.10), tuple(Vector(p(47, 21.62, 0.16)) + Vector((0, 0.10, 0)))], 0.03, (0, 0, 1), "alu", 0.003, smooth=False))
    # emergency light over the way in
    M = Matrix.Translation((0.0, 0.82, Z0 + 0.0605))
    g.add(emergency_lamp(), M=M)
    g.lamp(0.105, 0.03, M=M @ place(0, 0, 0.022), power=70, color=(1.0, 0.86, 0.6), layer="emergency")
    g.label("HARMONY", -0.0, 0, M=Matrix.Translation((0.0, 0.745, Z0 + 0.0606)), h=0.036, color="#20262b")
    for prop, a, z, how in (("torch", -14, 21.5, "velcro"),):
        g.add(velcro(0.05, 0.05), M=C.at(a, z, 0.0))
        g.stow(prop, how=how, M=C.at(a, z, 0.004))


def gauge(name, unit):
    g = Group()
    g.add(lathe([(0.042, 0), (0.042, 0.022), (0.038, 0.027), (0.034, 0.027), (0.033, 0.019), (0, 0.019)], "black-anod", 28))
    g.add(prism(circle(0.033, 24), 0.0003, "tape-white", c=0, side=False), 0, 0, 0.0192)
    for i in range(9):
        a = math.radians(225 - i * 33.75)
        g.label(str(i * 2), math.cos(a) * 0.024, math.sin(a) * 0.024, 0.0199, h=0.0048)
    g.add(prism(rect(0.0016, 0.026, 0, 1, 0, 0.008), 0.0006, "plastic-red", c=0), 0, 0, 0.0215, rz=-38)
    g.label(unit, 0, -0.012, 0.0199, h=0.004)
    g.label(name, 0, 0.055, 0.0006, h=0.009, color="#20262b")
    return g

