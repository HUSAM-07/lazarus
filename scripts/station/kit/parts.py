"""Hardware: rails, tracks, fasteners, panels, connectors, switches, lamps, grilles. Real sizes, metres.
Everything stands on z = 0 and looks along +z. A function in lower case returns a Part or a Group."""
import math
import numpy as np
from mathutils import Matrix, Vector
from .geo import Geo, bar, box, circle, euler, lathe, place, prism, rect, rects, strap, tube
from .scene import Group, part, unique, rng

IN = 0.0254


# ---------------------------------------------------------------- fasteners
@part
def screw(r=0.0035, mat="steel-dark"):
    """Button head with a hex socket."""
    g = lathe([(r, 0), (r, r * 0.35), (r * 0.72, r * 0.62), (r * 0.42, r * 0.66)], mat, 10)
    return g.add(lathe([(r * 0.42, r * 0.66), (r * 0.38, r * 0.15), (0, r * 0.15)], "void", 6))


@part
def quarter(r=0.0075, mat="steel"):
    """Quarter-turn fastener (camloc): a dished stud in a grommet, slotted."""
    g = lathe([(r, 0), (r * 0.98, 0.0012), (r * 0.8, 0.0016), (r * 0.74, 0.0005)], mat, 12)
    g.add(lathe([(r * 0.72, 0.0005), (r * 0.66, 0.0014), (0, 0.0021)], mat, 10))
    return g.add(prism(rect(r * 1.15, r * 0.2), 0.0024, "void", c=0, side=False))


@part
def rivet(r=0.0022, mat="alu"):
    return lathe([(r, 0), (r * 0.8, r * 0.4), (r * 0.4, r * 0.62), (0, r * 0.68)], mat, 8)


# ---------------------------------------------------------------- structure
@part(res=0.35)
def seat_track(pitches=10, mat="alu"):
    """Aircraft seat track: 25.4 mm pitch, 12.7 mm holes joined by a slot. One length is `pitches` long, centred, along y."""
    g = Geo()
    p, w, sl, R, th = IN, 0.030, 0.0052, 0.0066, 0.0045
    L = pitches * p
    for sg in (1, -1):
        inner = []
        for k in range(pitches):
            y0 = -L / 2 + (k + 0.5) * p
            a = math.acos(sl / R)
            for q in range(4):
                t = -a + 2 * a * q / 3
                inner.append((R * math.cos(t), y0 + R * math.sin(t)))
        outer = [(w / 2, L / 2), (w / 2, -L / 2)]
        pts = np.array([(sl, -L / 2)] + inner + [(sl, L / 2)] + outer)[::-1]
        if sg < 0:
            pts = pts[::-1] * [-1, 1]
        g.add(prism(pts, th, mat, c=0))
    g.add(prism(rect(0.0145, L), 0.0004, "steel-dark", c=0, side=False))
    return g


@part(res=0.5)
def post(length, w=0.034, d=0.05, mat="alu"):
    """Rack post: a squared tube along y, standing d out."""
    return prism(rect(w, length), d, mat, c=0.0015)


def track(length, mat="alu"):
    """Seat track of any length (cut from standard ones) with its screws, along y."""
    g = Group()
    n = max(1, round(length / IN))
    y, left = -n * IN / 2, n
    while left:
        k = 20 if left >= 20 else 10 if left >= 10 else 5 if left >= 5 else left
        g.add(seat_track(k, mat), 0, y + k * IN / 2)
        y += k * IN
        left -= k
    for i in range(int(length / 0.2) + 1):
        for s in (-1, 1):
            g.add(rivet(), s * 0.0115, -length / 2 + 0.02 + i * (length - 0.04) / max(1, int(length / 0.2)), 0.0045)
    return g


# ---------------------------------------------------------------- handrails
@part(res=0.8)
def _rail(L, mat):
    o = np.array([(math.cos(t) * 0.0065 + (0.0105 if math.cos(t) > 0 else -0.0105), math.sin(t) * 0.0085) for t in np.linspace(-math.pi / 2, 1.5 * math.pi, 16, endpoint=False)])
    # a dog-bone: a little thinner in the middle
    return bar(o, L, mat, c=0.0012)


@part
def _rail_foot(mat="alu-bead"):
    """End fitting: a post on a shoe that locks into the seat track, with its knurled knob."""
    g = Geo()
    g.add(prism(rects(0.052, 0.03, (0.008, 0.008, 0.004, 0.004), 3), 0.007, mat, c=0.0012))
    g.add(prism(rect(0.026, 0.021, 0.005, 3), 0.046, mat, c=0.002, z=0.007), place(0.004, 0, 0))
    g.add(prism(rects(0.036, 0.026, (0.010, 0.010, 0.003, 0.003), 4), 0.0235, mat, c=0.002, back=True), place(0.0, 0, 0.044))
    g.add(lathe([(0.0062, 0), (0.0062, 0.007), (0.005, 0.0082), (0, 0.0084)], "steel", 12), place(-0.019, 0, 0.007))
    return g


def handrail(L=0.546, mat="blue-anod", hold=True, high=0.056, label=True):
    """IVA handrail along x: flat bar between two feet, 56 mm off the wall (a hand fits behind). Real lengths: 0.216, 0.546, 1.054."""
    g = Group("handrail")
    g.add(_rail(round(L - 0.03, 4), mat), 0, 0, high)
    for s in (-1, 1):
        g.add(_rail_foot(), s * (L / 2 - 0.014), 0, 0, rz=0 if s < 0 else 180)
    if hold:
        g.handhold((-L / 2 + 0.05, 0, high), (L / 2 - 0.05, 0, high), 0.0135)
    if label and L > 0.4:
        g.label("HANDRAIL  SEG 32117034-3", -L * 0.2, 0, high + 0.0088, h=0.0032, color="#dfe6ee")
    return g


# ---------------------------------------------------------------- panels
@part
def plate(w, h, t=0.003, r=0.006, mat="white", c=0.0012, holes=()):
    """A flat panel, corners rounded, edge broken. holes: ('c', x, y, r) or ('r', x, y, w, h, r)."""
    H = [circle(q[3], 16, q[1], q[2]) if q[0] == "c" else rect(q[3], q[4], q[5], 3, q[1], q[2]) for q in holes]
    return prism(rect(w, h, r, 4), t, mat, c=c, holes=H)


def panel(w, h, mat="white", t=0.003, r=0.006, fix=quarter, step=0.2, inset=0.016, holes=(), sides="tblr", c=0.0012, z=0.0):
    """Closeout panel with fasteners round its edge."""
    g = Group("panel")
    g.add(plate(round(w, 4), round(h, 4), t, r, mat, c, holes), 0, 0, z)
    if fix:
        nx, ny = max(1, round((w - 2 * inset) / step)), max(1, round((h - 2 * inset) / step))
        at = set()
        for i in range(nx + 1):
            x = -w / 2 + inset + i * (w - 2 * inset) / nx
            if "t" in sides: at.add((round(x, 4), round(h / 2 - inset, 4)))
            if "b" in sides: at.add((round(x, 4), round(-h / 2 + inset, 4)))
        for i in range(ny + 1):
            y = -h / 2 + inset + i * (h - 2 * inset) / ny
            if "l" in sides: at.add((round(-w / 2 + inset, 4), round(y, 4)))
            if "r" in sides: at.add((round(w / 2 - inset, 4), round(y, 4)))
        for k, (x, y) in enumerate(sorted(at)):
            g.add(fix(), x, y, z + t, rz=(k * 47) % 90 if fix is quarter else k * 23)
    return g


@part(res=0.6)
def _louvre(w, mat):
    return bar(np.array([(-0.006, -0.0007), (0.006, 0.0045), (0.0055, 0.0056), (-0.0065, 0.0005)]), w, mat, c=0)


def grille(w=0.3, h=0.12, mat="white", kind="louvre"):
    """Air grille: louvres in a frame, or a perforated screen."""
    g = Group("grille")
    g.add(plate(w, h, 0.005, 0.006, mat, holes=(("r", 0, 0, round(w - 0.036, 4), round(h - 0.036, 4), 0.004),)))
    if kind == "louvre":
        n = max(2, int((h - 0.04) / 0.011))
        for i in range(n):
            g.add(_louvre(round(w - 0.036, 4), mat), 0, -(h - 0.046) / 2 + i * (h - 0.046) / (n - 1), 0.0005)
        g.add(plate(round(w - 0.03, 4), round(h - 0.03, 4), 0.0002, 0, "void", 0), 0, 0, -0.012)
    else:
        g.add(plate(round(w - 0.03, 4), round(h - 0.03, 4), 0.0004, 0, "mesh", 0), 0, 0, 0.0015)
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(screw(), sx * (w / 2 - 0.009), sy * (h / 2 - 0.009), 0.005)
    return g


# ---------------------------------------------------------------- latches, handles, hinges
@part
def handle(L=0.11, high=0.034, r=0.0045, mat="alu"):
    """A bent-wire pull handle along x."""
    k = 0.012
    p = [(-L / 2, 0, 0), (-L / 2, 0, high - k), (-L / 2 + k * 0.3, 0, high - k * 0.3), (-L / 2 + k, 0, high), (L / 2 - k, 0, high), (L / 2 - k * 0.3, 0, high - k * 0.3), (L / 2, 0, high - k), (L / 2, 0, 0)]
    g = tube(p, r, mat, 10, cap=False, smooth=False)
    for s in (-1, 1):
        g.add(lathe([(r * 1.9, 0), (r * 1.9, 0.0025), (r * 1.2, 0.004)], mat, 12), place(s * L / 2, 0, 0))
    return g


def pull(L=0.11, high=0.034, r=0.0045, mat="alu"):
    g = Group("pull")
    g.add(handle(L, high, r, mat))
    g.handhold((-L / 2 + 0.012, 0, high), (L / 2 - 0.012, 0, high), r)
    return g


@part
def latch_base(mat="steel"):
    g = prism(rect(0.026, 0.05, 0.003), 0.004, mat, c=0.0008)
    for y in (-0.019, 0.019):
        g.add(screw(0.0026).geo, place(0, y, 0.004))
    return g


@part
def latch_lever(mat="steel"):
    """Over-centre latch lever: pivot at its top, hanging down −y, closed at rest."""
    g = prism(rects(0.018, 0.038, (0.007, 0.002, 0.002, 0.007), 3, 0, -0.016), 0.004, mat, c=0.001, back=True)
    g.add(bar(circle(0.004, 10), 0.024, mat, c=0.0008))
    g.add(prism(rect(0.018, 0.004, 0.001, 2, 0, -0.035), 0.008, mat, c=0.001))
    return g


def latch(g, id, x, y, z=0, rz=0, label="Latch", open_=110, mat="steel"):
    """Adds a working latch to group g."""
    M = place(x, y, z, rz=rz)
    g.add(latch_base(mat), M=M)
    g.control(id, "latch", latch_lever(mat), M=M @ place(0, 0.014, 0.0075), axis=(-1, 0, 0), range=(0, open_), detents=[0, open_],
              shape="pinch", at=(0, -0.033, 0.004), out=(0, -0.3, 0.954), along=(1, 0, 0), radius=0.009, label=label)


@part(res=0.7)
def hinge(L=0.05, mat="steel"):
    g = prism(rect(L, 0.03, 0.002), 0.002, mat, c=0.0006)
    g.add(bar(circle(0.0035, 10), L, mat, c=0.0005), place(0, 0, 0.003))
    for x in (-L * 0.32, L * 0.32):
        for y in (-0.0095, 0.0095):
            g.add(rivet().geo, place(x, y, 0.002))
    return g


@part
def paddle(mat="black-anod"):
    """Flush paddle latch: a dished cup with a flap."""
    g = prism(rect(0.056, 0.04, 0.005), 0.003, mat, c=0.0008, holes=[rect(0.042, 0.027, 0.004)], hole_depth=0.012)
    g.add(prism(rect(0.042, 0.027), 0.0002, mat, c=0, side=False), place(0, 0, -0.009))
    g.add(prism(rect(0.040, 0.015, 0.002, 2, 0, 0.005), 0.0028, "alu", c=0.0006, back=True), place(0, 0, -0.001, rx=-7))
    return g


# ---------------------------------------------------------------- connectors and controls
def knurl(r, h, n, mat):
    """A grip ring: n flutes round a short cylinder."""
    a = np.arange(n * 2) / (n * 2) * 2 * math.pi
    q = r * (1 - 0.07 * (np.arange(n * 2) % 2))
    return prism(np.stack([np.cos(a) * q, np.sin(a) * q], 1), h, mat, c=0.0005)


@part(res=0.7)
def connector(r=0.0135, L=0.028, mat="alu-bead", cap=False):
    """Circular bayonet connector: flange, knurled ring, shell. A cable leaves from its end (z = L)."""
    g = prism(rect(r * 2.6, r * 2.6, r * 0.35, 3), 0.0025, mat, c=0.0006)
    g.add(lathe([(r * 0.86, 0.0025), (r * 0.86, 0.006), (r, 0.0065), (r, 0.0155), (r * 0.9, 0.0165), (r * 0.8, 0.0165), (r * 0.78, L * 0.8), (r * 0.55, L), (0, L)], mat, 14))
    g.add(knurl(r * 1.05, 0.0075, 14, mat), place(0, 0, 0.0072))
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(screw(0.0018).geo, place(sx * r * 1.05, sy * r * 1.05, 0.0025))
    if cap:
        g.add(lathe([(r * 0.8, 0.0165), (r * 0.8, 0.0175), (r * 0.35, 0.0185), (0, 0.0185)], "steel-dark", 16))
    return g


@part(res=0.7)
def socket(r=0.0125, mat="alu-bead"):
    """An empty receptacle: pins in the dark."""
    g = prism(rect(r * 2.7, r * 2.7, r * 0.35, 3), 0.0025, mat, c=0.0006)
    g.add(lathe([(r * 0.95, 0.0025), (r * 0.95, 0.010), (r * 0.82, 0.010), (r * 0.8, 0.003), (0, 0.003)], mat, 18))
    g.add(prism(circle(r * 0.78, 16), 0.0003, "plastic-black", c=0, side=False), place(0, 0, 0.0032))
    for k in range(7):
        a = k / 6 * 2 * math.pi
        q = 0 if k == 6 else r * 0.45
        g.add(lathe([(0.0008, 0.0033), (0.0008, 0.0075), (0, 0.008)], "gold", 6), place(math.cos(a) * q, math.sin(a) * q))
    return g


@part
def dust_cap(r=0.0135, mat="alu"):
    """A capped port: knurled cover on a lanyard lug."""
    g = lathe([(r * 1.15, 0), (r * 1.15, 0.0025), (r * 0.98, 0.003), (r * 0.98, 0.012), (r * 0.88, 0.0135), (r * 0.3, 0.0138), (0, 0.0132)], mat, 20)
    g.add(knurl(r * 1.03, 0.0068, 16, mat), place(0, 0, 0.0042))
    return g


@part
def toggle_base(mat="steel"):
    g = lathe([(0.0085, 0), (0.0085, 0.0018), (0.0062, 0.0022), (0.0062, 0.0062), (0.0052, 0.0068), (0.0034, 0.0064), (0, 0.006)], mat, 12)
    return g


@part
def toggle_bat(mat="alu"):
    """Pivot at the origin, bat along +z."""
    return lathe([(0.0022, 0), (0.0026, 0.012), (0.0036, 0.0185), (0.0032, 0.0212), (0.0014, 0.0224), (0, 0.0225)], mat, 10)


@part
def toggle_guard(mat="steel"):
    g = Geo()
    for s in (-1, 1):
        g.add(tube([(s * 0.013, -0.016, 0), (s * 0.013, -0.016, 0.022), (s * 0.013, 0.016, 0.022), (s * 0.013, 0.016, 0)], 0.0016, mat, 8, smooth=False, cap=False))
    return g


def toggle(g, id, x, y, z=0, label="", rz=0, guard=False, on=True, use=None):
    """A bat switch that works: down is off, up is on."""
    M = place(x, y, z, rz=rz)
    g.add(toggle_base(), M=M)
    if guard:
        g.add(toggle_guard(), M=M)
    g.control(id, "toggle", toggle_bat(), M=M @ place(0, 0, 0.004), axis=(-1, 0, 0), range=(-17, 17), detents=[-17, 17], value=17 if on else -17,
              shape="pinch", at=(0, 0, 0.019), out=(0, 0, 1), along=(1, 0, 0), radius=0.0035, label=label, use=use)


@part
def breaker_body(mat="black"):
    return prism(rect(0.019, 0.04, 0.0015, 2), 0.009, mat, c=0.0008, holes=[rect(0.011, 0.022, 0.001, 1)], hole_depth=0.006)


@part
def breaker_bat(mat="plastic-white"):
    g = prism(rect(0.009, 0.0065, 0.001, 2), 0.016, mat, c=0.0012)
    g.add(prism(rect(0.0095, 0.018, 0.001, 1), 0.0022, "plastic-black", c=0.0006), place(0, 0, 0))
    return g


def breaker(g, id, x, y, z=0, label="", on=True, use=None):
    M = place(x, y, z)
    g.add(breaker_body(), M=M)
    g.control(id, "breaker", breaker_bat(), M=M @ place(0, 0, 0.004), axis=(-1, 0, 0), range=(-20, 20), detents=[-20, 20], value=20 if on else -20,
              shape="pinch", at=(0, 0, 0.014), out=(0, 0, 1), along=(1, 0, 0), radius=0.0048, label=label, use=use)


@part
def knob_cap(r=0.014, h=0.017, mat="plastic-black"):
    """Fluted knob, pointer to +y."""
    a = np.arange(36) / 36 * 2 * math.pi
    q = r * (1 - 0.05 * (np.arange(36) % 3 == 0))
    g = prism(np.stack([np.cos(a) * q, np.sin(a) * q], 1), h, mat, c=0.0018)
    g.add(lathe([(r * 1.2, 0), (r * 1.2, 0.0022), (r * 1.0, 0.0034)], mat, 20))
    g.add(prism(rect(0.0016, r * 0.72, 0.0004, 1, 0, r * 0.52), 0.0004, "plastic-white", c=0), place(0, 0, h))
    return g


def knob(g, id, x, y, z=0, label="", r=0.014, range=(-135, 135), detents=None, value=0, use=None):
    g.control(id, "knob", knob_cap(r, round(r * 1.2, 4)), x, y, z, axis=(0, 0, -1), range=range, detents=detents, value=value,
              shape="turn", at=(0, 0, r * 0.7), out=(0, 0, 1), along=(0, 0, 1), radius=r, label=label, use=use)


@part
def button_bezel(w=0.018, h=0.018, mat="plastic-black"):
    return prism(rect(w, h, 0.002, 2), 0.004, mat, c=0.0007, holes=[rect(w * 0.76, h * 0.76, 0.0012, 1)], hole_depth=0.004)


@part
def button_cap(w=0.013, h=0.013, mat="plastic-grey"):
    return prism(rect(w, h, 0.0012, 2), 0.006, mat, c=0.0009)


def button(g, id, x, y, z=0, label="", w=0.018, h=0.018, mat="plastic-grey", use=None):
    g.add(button_bezel(w, h), x, y, z)
    g.control(id, "button", button_cap(round(w * 0.72, 4), round(h * 0.72, 4), mat), x, y, z, axis=(0, 0, -1), range=(0, 0.003), detents=None, value=0, spring=0,
              motion="slide", shape="press", at=(0, 0, 0.006), out=(0, 0, 1), label=label, use=use)


@part
def led(r=0.0024, mat="led-green"):
    g = lathe([(r * 1.7, 0), (r * 1.6, 0.0014), (r * 1.1, 0.0016)], "black-anod", 10)
    return g.add(lathe([(r, 0.0008), (r * 0.95, 0.0022), (r * 0.6, 0.0032), (0, 0.0036)], mat, 10))


# ---------------------------------------------------------------- lamps
@part(res=0.7)
def lamp_housing(L=0.52, w=0.2):
    """General luminaire: a white tray with a bevelled frame round the diffuser."""
    g = prism(rect(L, w, 0.008), 0.05, "white-clean", c=0.004, holes=[rect(L - 0.05, w - 0.05, 0.006)], hole_depth=0.012)
    for sx in (-1, 1):
        g.add(prism(rect(0.012, w * 0.6, 0.002), 0.004, "alu", c=0.001), place(sx * (L / 2 + 0.005), 0, 0.02))
        for sy in (-1, 1):
            g.add(screw(0.003).geo, place(sx * (L / 2 - 0.012), sy * (w / 2 - 0.012), 0.05))
    return g


@part
def lamp_lens(L=0.52, w=0.2):
    return prism(rect(L - 0.05, w - 0.05, 0.005), 0.0005, "lens", c=0, side=False)


def lamp(g, id, x=0, y=0, z=0, M=None, L=0.52, w=0.2, power=9.0, color=(1.0, 0.99, 0.972)):
    """A working lamp unit: housing, diffuser, its switch, and its light for the bake. Adds to group g."""
    k = Group("lamp")
    k.add(lamp_housing(L, w))
    k.add(lamp_lens(L, w), 0, 0, 0.038)
    k.lamp(L - 0.06, w - 0.06, 0, 0, 0.0525, power=power, color=color)
    k.add(plate(0.05, 0.024, 0.001, 0.002, "alu", 0.0003), L / 2 - 0.05, w / 2 - 0.0125, 0.0502)
    k.label("LTG  ON·OFF", L / 2 - 0.05, w / 2 - 0.006, 0.0516, h=0.0028)
    knob(k, id, L / 2 - 0.05, -w / 2 + 0.0125, 0.05, "Lamp", r=0.0085, range=(0, 60), detents=[0, 60], value=60)
    g.add(k, x, y, z, M=M)


@part
def emergency_lamp():
    g = prism(rect(0.13, 0.05, 0.006), 0.02, "plastic-white", c=0.002, holes=[rect(0.112, 0.034, 0.004)], hole_depth=0.004)
    return g.add(prism(rect(0.112, 0.034, 0.004), 0.0004, "lens-emergency", c=0, side=False), place(0, 0, 0.017))


# ---------------------------------------------------------------- cables
CLIPS = ("tape-white", "cable-black")


@part
def boot(r=0.005, L=0.03, mat="cable-black"):
    """Strain relief: tapers from a connector to the cable, along +z."""
    return lathe([(r * 1.9, 0), (r * 1.85, L * 0.35), (r * 1.25, L * 0.85), (r * 1.02, L)], mat, 10)


def cable(pts, r=0.004, mat="cable-white", seg=9, ends=None, tags=None, seed=0, res=0.7, turn=6):
    """A cable through points (weightless: it keeps the bends it was stowed with). ends: connector material at (start, end).
    tags: texts of flag labels wrapped round it."""
    from .geo import catmull, frames
    g = Group("cable")
    g.add(unique(tube(pts, r, mat, seg, 0.01, turn), "cable", res))
    P = catmull(pts)
    T, U, W = frames(P)
    for k, e in zip((0, -1), ends or ()):
        if e:
            d = T[k] if k == 0 else -T[k]
            M = Vector(d).to_track_quat("Z", "Y").to_matrix().to_4x4()
            M.translation = Vector(P[k])
            g.add(boot(round(r, 4), round(r * 7, 4), mat), M=M)
    R = rng(seed)
    for t in tags or ():
        i = min(len(P) - 2, max(1, int(len(P) * R.uniform(0.25, 0.75))))
        M = Matrix((Vector(T[i]), Vector(U[i]), Vector(W[i]))).transposed().to_4x4()
        M.translation = Vector(P[i])
        g.add(flag(round(r, 4)), M=M @ euler(R.uniform(0, 360), 0, 0))
        g.label(t, 0.0, r + 0.014, 0.0006, h=0.0026, M=g.items[-1][1] @ place(0.0, r + 0.013, 0.0006), w=0.03)
    return g


@part
def flag(r=0.004):
    """A label folded round a cable: a sleeve and a flag."""
    g = Geo()
    g.add(bar(circle(r + 0.0004, 10), 0.034, "tape-white", c=0.0002))
    f = prism(rect(0.034, 0.022, 0.001, 1, 0, r + 0.011), 0.0005, "tape-white", c=0.0001, back=True)
    return g.add(f)


@part
def cable_clip(r=0.005, mat="plastic-white"):
    """P-clip on a screw."""
    g = lathe([(r + 0.0012, -0.005), (r + 0.0012, 0.005)], mat, 12).moved(place(0, 0, r + 0.001, ry=90))
    g.add(prism(rect(0.010, 0.016, 0.002, 2, 0, -0.012), 0.0022, mat, c=0.0005))
    return g.add(screw(0.0028).geo, place(0, -0.013, 0.0022))


def bundle(path, n=6, r=0.012, seed=1, mats=("cable-white", "cable-white", "cable-grey", "cable-black", "cable-blue", "cable-white"), rs=(0.0028, 0.0055), tie=0.22, seg=6, res=0.5):
    """Cables laid along a path, loosely twisted, tied every so often."""
    from .geo import catmull, frames
    R = rng(seed)
    g = Group("bundle")
    P = catmull(path, 0.05, 20)
    # even steps so the twist is even
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    m = max(3, int(s[-1] / 0.11))
    q = np.linspace(0, s[-1], m + 1)
    P = np.stack([np.interp(q, s, P[:, k]) for k in range(3)], 1)
    T, U, W = frames(P)
    for i in range(n):
        a0, tw, rr = R.uniform(0, 6.28), R.uniform(-2, 2), r * math.sqrt(R.uniform(0.05, 1))
        w = [R.uniform(0.6, 1.35) for _ in range(m + 1)]
        pts = [P[k] + (U[k] * math.cos(a0 + tw * q[k] + 0.5 * math.sin(k * 1.7 + i)) + W[k] * math.sin(a0 + tw * q[k])) * rr * w[k] for k in range(m + 1)]
        g.add(unique(tube(pts, R.uniform(*rs), R.choice(mats), seg, turn=18, cap=False), "wire", res))
    if tie:
        for k in range(max(1, int(s[-1] / tie))):
            i = int((k + 0.5) / max(1, int(s[-1] / tie)) * m)
            M = Matrix((Vector(U[i]), Vector(W[i]), Vector(T[i]))).transposed().to_4x4()
            M.translation = Vector(P[i])
            g.add(tie_ring(round(r * 1.25, 4)), M=M)
    return g


def loom(a, b, na, nb, n=6, sag=0.08, seed=0, mats=("cable-white", "cable-white", "cable-white", "cable-grey", "cable-white", "cable-blue", "cable-black"), rs=(0.0022, 0.0048), flags=2, via=None, plugs=()):
    """What years of add-ons look like: cables that share both ends, each with its own slack, and paper flags on them.
    a, b: the ends; na, nb: the way out of the wall there; via: a point they are all tied to on the way; plugs: where its sockets are, from b."""
    R = rng(seed + 500)
    g = Group("loom")
    a, b, na, nb = Vector(a), Vector(b), Vector(na), Vector(nb)
    across = (b - a).cross(na + nb).normalized()
    jitter = lambda s: Vector((R.gauss(0, s), R.gauss(0, s), R.gauss(0, s)))
    for i in range(n):
        o = across * (i - (n - 1) / 2) * 0.011
        k = sag * R.uniform(0.35, 1.5)
        p, q = a + o + jitter(0.004), b + o + jitter(0.004)
        mid = [Vector(via) + jitter(0.008)] if via else []
        pts = [p, p + na * 0.03, p.lerp(q, 0.25) + na * k * 0.8 + jitter(0.022), *mid, p.lerp(q, 0.72) + nb * k + jitter(0.022), q + nb * 0.03, q]
        if not mid:
            pts.insert(3, p.lerp(q, 0.5) + (na + nb) * k * 0.55 + jitter(0.03))
        r = R.uniform(*rs)
        if plugs:
            q = b + plugs[i % len(plugs)]
            pts[-2:] = [q + nb * 0.055, q + nb * 0.02]
            g.add(connector(0.0115), M=Matrix.Translation(q) @ nb.to_track_quat("Z", "Y").to_matrix().to_4x4())
        g.add(cable(pts, r, R.choice(mats), 7, ends=(i % 2 == 0, i % 3 != 1), tags=[f"W{R.randint(1000, 9999)}  P{R.randint(1, 40)}"] * (1 if i < flags else 0) or None, seed=seed * 31 + i, res=0.5))
    if via:
        g.add(tie_ring(round(0.005 * n ** 0.5 + 0.004, 4)), M=Matrix.Translation(Vector(via)) @ (b - a).to_track_quat("Z", "Y").to_matrix().to_4x4())
    return g


@part
def tie_ring(r=0.014, mat="velcro-black"):
    return lathe([(r * 1.02, -0.007), (r * 1.05, -0.005), (r * 1.05, 0.005), (r * 1.02, 0.007)], mat, 14)


def coil(r=0.09, turns=5, cr=0.0035, mat="cable-white", seed=0, tail=0.25):
    """Spare cable, coiled and tied, hanging about the origin in the xy plane."""
    R = rng(seed)
    p = []
    n = turns * 9
    for i in range(n):
        a = i / 9 * 2 * math.pi
        q = r * (1 + R.uniform(-0.07, 0.07))
        p.append((math.cos(a) * q, math.sin(a) * q * 0.94, 0.012 + R.uniform(-1, 1) * 0.009 + i / n * 0.012))
    e = p[-1]
    p += [(e[0] + tail * 0.4, e[1] - tail * 0.2, 0.03), (e[0] + tail * 0.8, e[1] - tail * 0.9, 0.01)]
    g = Group("coil")
    g.add(unique(tube(p, cr, mat, 6, turn=22), "coil", 0.5))
    for a in (90, 215, 330):
        t = math.radians(a)
        g.add(tie_ring(0.016), math.cos(t) * r, math.sin(t) * r * 0.94, 0.018, rx=90, rz=0, M=place(math.cos(t) * r, math.sin(t) * r * 0.94, 0.018, rz=a) @ euler(90, 0, 0))
    return g


def duct(pts, r=0.055, mat="duct", collar=True, seg=16, pitch=0.021):
    """Flexible air duct with real rings."""
    from .geo import catmull, frames
    g = Group("duct")
    g.add(unique(tube(pts, r, mat, seg, ripple=(pitch, r * 0.09), cap=False), "duct", 0.8))
    P = catmull(pts)
    T, _, _ = frames(P)
    if collar:
        for k, d in ((0, 1), (-1, -1)):
            M = Vector(T[k] * d).to_track_quat("Z", "Y").to_matrix().to_4x4()
            M.translation = Vector(P[k])
            g.add(duct_collar(r), M=M)
    return g


@part
def duct_collar(r=0.055, mat="alu"):
    g = lathe([(r * 1.16, -0.004), (r * 1.16, 0.004), (r * 1.06, 0.006), (r * 1.06, 0.034), (r * 1.02, 0.036)], mat, 24)
    return g.add(lathe([(r * 1.09, 0.016), (r * 1.09, 0.027)], "steel", 24))


# ---------------------------------------------------------------- small stuff on walls
@part
def velcro(w=0.05, h=0.025, mat="velcro"):
    return prism(rect(w, h, 0.002, 2), 0.0022, mat, c=0.0008)


def stick(g, R, xs, ys, z, w=0.05, h=0.025, mat="velcro", turns=(0, 90), room=0.006):
    """A patch somewhere in the given ranges, clear of the ones already on this panel; none if there is no room left."""
    taken = g.__dict__.setdefault("stuck", [])
    for _ in range(12):
        x, y, rz = R.uniform(*xs), R.uniform(*ys), R.choice(turns)
        a, b = (h, w) if rz == 90 else (w, h)
        if all(abs(x - X) > (a + A) / 2 + room or abs(y - Y) > (b + B) / 2 + room for X, Y, A, B in taken):
            taken.append((x, y, a, b))
            return g.add(velcro(w, h, mat), x, y, z, rz=rz)


@part
def tape(w=0.05, h=0.02, mat="kapton"):
    return prism(rect(w, h, 0.0006, 1), 0.0003, mat, c=0.0001)


@part
def clipboard_clip(mat="brass"):
    """Bulldog clip."""
    g = prism(rect(0.032, 0.022, 0.002, 2), 0.009, mat, c=0.003)
    g.add(prism(rect(0.022, 0.018, 0.004, 3, 0, 0.018), 0.0016, mat, c=0.0005, back=True), place(0, 0, 0.006))
    return g


def sheet(g, x, y, z, w=0.14, h=0.19, rz=0, title="PROCEDURE", seed=0, tapes=True, lines=16, mat="paper"):
    """A printed page taped up."""
    k = Group("sheet")
    k.add(_page(w, h, seed % 4, mat))
    k.label(title, 0, 0, 0.0035, style="page", h=0.0034, w=w, hh=h, lines=lines, seed=seed)
    if tapes:
        for sx in (-1, 1):
            k.add(tape(0.034, 0.015, "tape-grey" if seed % 3 else "kapton"), sx * w * 0.44, h * 0.47, 0.0034, rz=sx * -38 + seed % 7)
    g.add(k, x, y, z, rz=rz)


@part
def _page(w, h, seed, mat):
    """Paper never lies flat: a slow curl and one lifted corner."""
    g = Geo()
    nx, ny = 15, 19
    X, Y = np.meshgrid(np.linspace(-w / 2, w / 2, nx), np.linspace(-h / 2, h / 2, ny), indexing="ij")
    u, v = X / w + 0.5, Y / h + 0.5
    # The print is flat, 3.5 mm up: the paper stays under it, and only the empty bottom corner comes off the wall.
    f = lambda u, v: 0.0006 + 0.0022 * np.sin((u * 1.3 + seed) * 2.1) ** 2 + 0.3 * np.clip(2 - u - v - 1.8, 0, 1) ** 2
    Z = f(u, v)
    e = 1e-3
    N = np.stack([-(f(u + e, v) - f(u - e, v)) / (2 * e * w), -(f(u, v + e) - f(u, v - e)) / (2 * e * h), np.ones_like(X)], 2)
    N /= np.linalg.norm(N, axis=2, keepdims=True)
    g.grid(np.stack([X, Y, Z], 2), N, np.stack([X, Y], 2), mat)
    return g


@part
def fire_port(mat="plastic-black"):
    """25 mm hole for the extinguisher's nozzle, closed by a push-in cover."""
    g = lathe([(0.02, 0), (0.02, 0.0018), (0.0165, 0.0028), (0.0145, 0.0022), (0.0145, 0.001)], "red-paint", 22)
    return g.add(lathe([(0.0143, 0.0008), (0.0135, 0.0016), (0.005, 0.002), (0, 0.0014)], mat, 18))


def fire_hole(g, x, y, z=0):
    g.add(fire_port(), x, y, z)
    g.label("FIRE\nPORT", x + 0.045, y, z + 0.0004, style="fire", h=0.0062, w=0.044, hh=0.03)


def place_label(g, code, x, y, z, h=0.011):
    """The station's location code, as on every rack: black on white in a black frame."""
    g.label(code, x, y, z, style="code", h=h)


def part_label(g, x, y, z, lines=("P/N 683-14207-3", "S/N 000117"), h=0.0022, bar=True, rz=0):
    """White sticker: part number, serial, bar code."""
    g.label("\n".join(lines), x, y, z, style="bar" if bar else "plate", h=h, rz=rz)
