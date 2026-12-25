"""The Russian segment: Zvezda's and Zarya's own hardware. Cloth-covered and painted closeouts on black-and-steel turn locks, numbered metal
plates, blue-grey switch panels, warm strip lamps, round hatches, ribbed hoses, water tanks, cargo bags held by elastic cord.
Kept light: a panel with its locks is about 200 triangles. Frames as everywhere in the kit: x right, y up, z out of the wall."""
import functools
import math
import re
import numpy as np
from mathutils import Matrix, Vector
from .geo import Geo, bar, basis, box, catmull, circle, euler, lathe, noise3, place, prism, rect, smooth_normals, strap, tube
from .parts import cable, connector, dust_cap, led, screw, socket, toggle
from .scene import Group, part, rng, unique
from .soft import _tri, bag_body

INK, PALE = "#1d1c19", "#e6e6dc"


# ---------------------------------------------------------------- closeouts
@part
def tile(w, h, mat="ru-peach", t=0.012, r=0.014, c=0.003):
    """A painted panel."""
    return prism(rect(w, h, r, 2), t, mat, c=c)


@part(res=0.9)
def padded(w, h, mat="ru-linen", seed=0, puff=0.0028):
    """A panel under cloth: soft edges, and the cloth not quite flat."""
    def line(L):
        n = max(3, round(L / 0.09))
        return np.concatenate([[-L / 2, -L / 2 + 0.003, -L / 2 + 0.011], np.linspace(-L / 2 + 0.05, L / 2 - 0.05, n), [L / 2 - 0.011, L / 2 - 0.003, L / 2]])
    X, Y = np.meshgrid(line(w), line(h), indexing="ij")
    e = np.minimum(w / 2 - abs(X), h / 2 - abs(Y))
    P = np.stack([X * 7 + seed * 3.1, Y * 7, X * 0], 2).reshape(-1, 3)
    n = noise3(P, seed).reshape(X.shape) + 0.5 * noise3(P * 2.6, seed + 3).reshape(X.shape)
    Z = np.where(e < 1e-6, 0.0, np.where(e < 0.006, 0.0085, 0.0125)) + np.where(e > 0.02, puff * (0.55 + 0.45 * n) * np.minimum(1, e / 0.09), 0)
    V = np.stack([X, Y, Z], 2)
    G = np.arange(X.size).reshape(X.shape)
    N = smooth_normals(V.reshape(-1, 3), _tri(np.stack([G[:-1, :-1], G[1:, :-1], G[1:, 1:], G[:-1, 1:]], -1).reshape(-1, 4)))
    g = Geo()
    g.grid(V, N.reshape(V.shape), np.stack([X, Y], 2), mat)
    return g


@part
def lock():
    """Turn lock: a black plate, a steel tongue, a slot for the key."""
    g = prism(rect(0.034, 0.050, 0.006, 1), 0.004, "black", c=0.0012)
    g.add(prism(rect(0.020, 0.032), 0.0030, "steel", c=0), place(0, 0, 0.004))
    return g.add(prism(rect(0.013, 0.0030), 0.0004, "void", c=0, side=False), place(0, 0, 0.0068))


@part
def stud(r=0.006):
    """Captive screw with a slot."""
    g = lathe([(r, 0), (r * 0.92, r * 0.42), (0, r * 0.5)], "steel", 8)
    return g.add(prism(rect(r * 1.5, r * 0.26), 0.0003, "void", c=0, side=False), place(0, 0, r * 0.52))


@part
def _tag(w=0.062, h=0.026):
    return prism(rect(w, h), 0.0012, "alu-bead", c=0.0003)


def number(g, n, x, y, z, w=0.062):
    """The engraved plate every closeout has: its number in the segment's plan."""
    g.add(_tag(w), x, y, z)
    g.label(str(n), x, y, z + 0.0016, h=0.0125, color=INK)


@part
def velour(L, w=0.025, mat="velcro-tan"):
    """A strip of hook-and-loop tape stuck along a panel."""
    return prism(rect(L, w), 0.0025, mat, c=0.0007)


def sticker(g, text, x, y, z, h=0.004, rz=0, style="plate", **k):
    g.label(text, x, y, z + 0.0004, h=h, style=style, rz=rz, **k)


def closeout(w, h, mat="ru-linen", n=None, seed=0, strip=0.42, locks=True, soft=None):
    """One panel of a wall with its locks and number."""
    R = rng(seed * 13 + 5)
    g = Group("closeout")
    w, h = round(w, 3), round(h, 3)
    soft = mat in ("ru-linen", "ru-linen-dark", "ru-tan") if soft is None else soft
    g.add(padded(w, h, mat, seed % 7) if soft else tile(w, h, mat))
    z = 0.0128 if soft else 0.012
    if locks and min(w, h) > 0.12:
        kx, ky = w / 2 - 0.034, h / 2 - 0.042
        at = [(-kx, ky), (kx, ky), (-kx, -ky), (kx, -ky)] if h > 0.3 and w > 0.2 else [(-kx, 0), (kx, 0)]
        for x, y in at:
            g.add(lock(), x, y, z)
    if n is not None and w > 0.2:
        number(g, n, R.uniform(-0.12, 0.12) * w, h / 2 - 0.03, z)
    if h > 0.24 and w > 0.3 and R.random() < strip:
        x, y = R.uniform(-0.12, 0.12) * w, R.uniform(-0.25, 0.15) * h
        how = R.random()  # a strip, two patches side by side, or a short one on end
        if how < 0.4:
            g.add(velour(round(w * R.choice((0.3, 0.45, 0.62)), 3)), x * 0.5, y, z)
        elif how < 0.75:
            for s in (-1, 1):
                g.add(velour(0.05, 0.05, R.choice(("velcro-tan", "velcro-tan", "velcro-black"))), x + s * w * 0.14, y, z, rz=R.uniform(-3, 3))
        else:
            g.add(velour(0.13), x, y, z, rz=90)
    g.z = z
    return g


# What is written on things is Russian; the prompt a player reads is English.
EN = {
    "АККУМУЛЯТОР": "Battery", "АППАРАТУРА": "Equipment", "АПТЕЧКА": "First-aid kit", "АРУ": "Gain control unit", "БВС": "Onboard computer", "БОРТДОКУМЕНТЫ": "Flight documents",
    "ВВОД": "Data entry", "ВЕНТ": "Fan", "ВИДЕО": "Video gear", "ГЖТ": "Coolant loop", "ГИГИЕНА": "Hygiene supplies", "ГОРЯЧАЯ ВОДА": "Hot water", "ДАТЧ": "Sensors",
    "ДОКУМЕНТЫ": "Documents", "ЗАПИСЬ": "Recorder", "ЗИП": "Spare parts", "ИНСТРУМЕНТ": "Tools", "КАБЕЛИ": "Cables", "КЛАПАН": "Valve", "КУРС": "Kurs docking radar", "НАСОС": "Pump",
    "ОБОГР": "Heater", "ОДЕЖДА": "Clothing", "ОПТИКА": "Lenses", "ОТХОДЫ": "Waste", "ПЕРЕНОСНЫЕ ПРИБОРЫ": "Portable instruments", "ПИТАН": "Power", "ПОДОГРЕВ": "Food warmer",
    "ПОСУДА": "Cutlery and dishes", "ПРОБЫ": "Samples", "РАЦИОН": "Food ration", "РЕЗЕРВ": "Spare circuit", "САЛФЕТКИ": "Wipes", "СВЕТ": "Lights", "СВЯЗЬ": "Radio",
    "СКВ": "Air conditioner", "ТВ": "TV channel", "ТЁПЛАЯ ВОДА": "Warm water", "УКЛАДКА": "Stowage bag", "ФИЛЬТРЫ": "Filters", "ФИЛЬТРЫ ПФ": "Dust filters", "ХЛЕБ · ЧАЙ": "Bread and tea",
    "ХОЛОДИЛЬНИК": "Refrigerator",
}


def en(title):
    """The prompt for something with this Russian title; its number stays."""
    name, no = re.fullmatch(r"(.*?)[ -]?(\d*)", title.replace("\n", " ")).groups()
    return f"{EN[name]} {no}".strip()


def cupboard(id, w, h, mat="ru-peach", n=None, title="", seed=0, load="packs", soft=False, swing=110):
    """A hinged panel with something behind it."""
    g = Group("cupboard")
    w, h = round(w, 3), round(h, 3)
    d = 0.2
    k = g.inside(id)
    k.add(tile(w, h, "ru-linen-dark", 0.001, 0, 0), 0, 0, -d, res=0.12)
    for s in (-1, 1):
        k.add(tile(d, h, "ru-trim", 0.001, 0, 0), s * w / 2, 0, -d / 2, ry=-90 * s, res=0.12)
        k.add(tile(w, d, "ru-trim", 0.001, 0, 0), 0, s * h / 2, -d / 2, rx=90 * s, res=0.12)
    m = max(2, int(w / 0.11))
    R = rng(seed)
    for i in range(m):
        a, b = w / m - 0.012, h * R.uniform(0.55, 0.85)
        k.add(tile(round(a, 3), round(b, 3), R.choice(("print-light", "nomex-green", "foil", "ru-orange", "nomex")), 0.10, 0.008, 0.006), -w / 2 + (i + 0.5) * w / m, (b - h) / 2 + 0.01, -d + 0.01, res=0.12)
    k.add(cord((-w / 2 + 0.01, -0.04, -0.07), (w / 2 - 0.01, -0.03, -0.07)))
    q = Group()
    c = closeout(w, h, mat, n, seed, 0.3, locks=False, soft=soft)
    q.add(c, w / 2, 0, 0)
    q.add(lock(), w - 0.034, 0, c.z)
    q.add(grip(), w - 0.034, -0.075 if h > 0.26 else 0.0, c.z) if h > 0.26 else None
    if title:
        q.label(title, w * 0.42, -h * 0.12 if h > 0.26 else -h * 0.2, c.z + 0.0006, h=0.0085, color=INK)
    g.control(id, "door", q, -w / 2, 0, 0, axis=(0, -1, 0), range=(0, swing), detents=[0, swing], shape="pinch", at=(w - 0.034, -0.075 if h > 0.26 else 0, c.z + 0.012), out=(0, 0, 1),
              along=(0, 1, 0), radius=0.007, label=en(title) if title else f"Panel {n}")
    for y in (-h * 0.32, h * 0.32):
        g.add(_hinge(), -w / 2, y, c.z - 0.002)
    return g


@part
def grip():
    """A tab of webbing to pull a panel by."""
    return strap([(0, -0.024, 0), (0, -0.018, 0.008), (0, 0.006, 0.011), (0, 0.024, 0.0)], 0.018, (0, 0, 1), "webbing-black", 0.0014, turn=25)


@part
def _hinge():
    return prism(rect(0.022, 0.05), 0.003, "steel", c=0.0008).add(bar(circle(0.0032, 6), 0.05, "steel", c=0).moved(place(0, 0, 0.003, rz=90)))


@part
def _slat(h, mat):
    return prism(rect(0.005, h), 0.034, mat, c=0.001)


def radiator(w=0.42, h=0.18, mat="ru-rust", n=None):
    """Air intake: a frame with deep upright slats."""
    g = Group("radiator")
    w, h = round(w, 3), round(h, 3)
    g.add(prism_frame(w, h, 0.018, 0.045, mat))
    g.add(tile(round(w - 0.03, 3), round(h - 0.03, 3), "void", 0.001, 0, 0), 0, 0, -0.002, res=0.3)
    m = int((w - 0.036) / 0.027)
    for i in range(m):
        g.add(_slat(round(h - 0.036, 3), mat), -(w - 0.036) / 2 + (i + 0.5) * (w - 0.036) / m, 0, 0.002)
    if n is not None:
        number(g, n, 0, h / 2 + 0.02, 0.0)
    return g


@part
def prism_frame(w, h, b, t, mat, r=0.006, c=0.002):
    return prism(rect(w, h, r, 2), t, mat, c=c, holes=[rect(w - 2 * b, h - 2 * b, r * 0.6, 1)], hole_depth=t)


def vent(w, h, mat="ru-peach", n=None):
    """A closeout with a perforated window."""
    g = Group("vent")
    w, h = round(w, 3), round(h, 3)
    b = 0.045
    g.add(prism_frame(w, h, b, 0.012, mat, 0.012))
    g.add(tile(round(w - 2 * b, 3), round(h - 2 * b, 3), "mesh", 0.002, 0, 0), 0, 0, 0.004)
    for s in (-1, 1):
        for q in (-1, 1):
            g.add(stud(), s * (w / 2 - 0.02), q * (h / 2 - 0.02), 0.012)
    if n is not None:
        number(g, n, 0, h / 2 - 0.022, 0.012)
    return g


# ---------------------------------------------------------------- walls
def layout(g, M, L, H, cols, base=400, seed=0, cell="sm", y0=0.0, gap=0.009, back="ru-linen-dark"):
    """A wall as columns of panels. cols: [(share of the length, [(share of the height, what), …] from the top)]. what: a material name (a
    closeout in it), 'door:MAT:TITLE' or 'door:MAT:TITLE:SWING' (degrees), 'vent:MAT', 'radiator', a function (w, h, n, seed) → Group, or None (left open)."""
    tw = sum(c[0] for c in cols)
    x, n = -L / 2, base
    holes = []  # in the sheet behind it all, where a cupboard goes back through it
    for share, rows in cols:
        w = L * share / tw
        y, th = H / 2, sum(r[0] for r in rows)
        for r, what in rows:
            h = H * r / th
            n += 1
            a, b, sd = w - gap, h - gap, seed + n
            if what is None:
                k = None
            elif callable(what):
                k = what(a, b, n, sd)
            elif what.startswith("door"):
                _, m, t, *s = what.split(":")
                k = cupboard(f"{cell}:p{n}", a, b, m, n, t, sd, soft=m in ("ru-linen", "ru-tan"), swing=int(s[0]) if s else 110)
                holes.append((round(a, 3), round(b, 3), 0, 1, round(x + w / 2, 3), round(y - h / 2, 3)))
            elif what.startswith("vent"):
                k = vent(a, b, what.split(":")[1], n)
            elif what == "radiator":
                k = radiator(a, b)
            else:
                k = closeout(a, b, what, n, sd)
            if k:
                g.add(k, M=M @ place(x + w / 2, y0 + y - h / 2, 0))
            y -= h
        x += w
    g.add(backing(round(L, 3), round(H, 3), tuple(holes), back), M=M @ place(0, y0, -0.011), res=0.25)
    return n


@part(res=0.6)
def _post(L, r=0.0125, mat="alu"):
    return bar(circle(r, 10), L, mat, c=0.002)


@part
def _clamp():
    """Black bracket that holds a rail off the wall."""
    g = prism(rect(0.034, 0.044, 0.004, 1), 0.006, "black", c=0.001)
    g.add(prism(rect(0.022, 0.022), 0.030, "black", c=0.002), place(0, 0, 0.005))
    return g.add(prism(rect(0.032, 0.038, 0.005, 1), 0.034, "black", c=0.003, back=True), place(0, 0, 0.032))


def post(L, mat="alu", n=2):
    """A light tube along x that everything gets clipped to."""
    g = Group("post")
    g.add(_post(round(L, 3), 0.0125, mat), 0, 0, 0.05)
    for i in range(n):
        g.add(_clamp(), (i / max(1, n - 1) - 0.5) * (L - 0.09), 0, 0)
    g.handhold((-L / 2 + 0.07, 0, 0.05), (L / 2 - 0.07, 0, 0.05), 0.0125)
    return g


@part(res=0.7)
def _rail(L, mat):
    return bar(rect(0.024, 0.015, 0.005, 2), L, mat, c=0.002)


@part
def _foot(mat):
    g = prism(rect(0.045, 0.034, 0.006, 1), 0.005, mat, c=0.0012)
    g.add(prism(rect(0.026, 0.020, 0.004, 1), 0.044, mat, c=0.002), place(0, 0, 0.004))
    return g.add(stud(0.004).geo, place(0.016, 0, 0.005))


def rail(L=0.5, mat="ru-rail", high=0.054):
    """Handrail along x: a flat tan bar on two feet."""
    g = Group("rail")
    g.add(_rail(round(L, 3), mat), 0, 0, high)
    for s in (-1, 1):
        g.add(_foot(mat), s * (L / 2 - 0.025), 0, 0, rz=0 if s < 0 else 180)
    g.handhold((-L / 2 + 0.05, 0, high), (L / 2 - 0.05, 0, high), 0.012)
    return g


# ---------------------------------------------------------------- light
@part(res=0.7)
def _tray(L, w):
    return prism(rect(L, w, 0.006, 1), 0.042, "ru-white", c=0.003, holes=[rect(L - 0.07, w - 0.026, 0.004, 1)], hole_depth=0.012)


@part
def _lens(L, w):
    """Ribbed diffuser."""
    g = Geo()
    m = 5
    for i in range(m):
        g.add(bar(np.array([(-w / m / 2, 0), (w / m / 2, 0), (w / m / 4, 0.0035), (-w / m / 4, 0.0035)]), L, "lens-warm", c=0), place(0, (i - (m - 1) / 2) * w / m, 0))
    return g


def lamp(id, L=0.46, w=0.115, power=10.0, on=True):
    """Strip lamp with its switch, warmer and smaller than the ones in the labs."""
    g = Group("lamp")
    g.add(_tray(L, w))
    g.add(_lens(round(L - 0.07, 3), round(w - 0.026, 3)), 0, 0, 0.032)
    if on:
        g.lamp(L - 0.08, w - 0.032, 0, 0, 0.044, power=power, color=(1.0, 0.95, 0.86))
    g.control(id, "knob", _turn(), L / 2 - 0.017, 0, 0.042, axis=(0, 0, -1), range=(0, 90), detents=[0, 90], value=90, shape="turn", at=(0, 0, 0.008), out=(0, 0, 1), along=(0, 0, 1), radius=0.009, label="Lamp")
    return g


@part
def _turn(r=0.0095, h=0.013, mat="black"):
    """A small knob with a bar across."""
    g = lathe([(r, 0), (r, h * 0.35), (r * 0.9, h * 0.4), (0, h * 0.4)], mat, 10)
    g.add(prism(rect(r * 0.6, r * 1.9, r * 0.2, 1), h, mat, c=0.001))
    return g.add(prism(rect(0.0012, r * 0.8), 0.0003, "plastic-white", c=0, side=False), place(0, r * 0.45, h))


# ---------------------------------------------------------------- switch panels
@part
def _bat():
    """A switch in one piece, bat up."""
    g = lathe([(0.0065, 0), (0.0065, 0.0028), (0.0042, 0.004), (0, 0.0042)], "steel", 8)
    return g.add(lathe([(0.0019, 0), (0.0031, 0.015), (0.0022, 0.018), (0, 0.0184)], "alu", 6), place(0, 0, 0.0035, rx=-16))


@part
def _capkey(w=0.018, h=0.014, mat="lit-white"):
    return prism(rect(w, h), 0.006, mat, c=0.0013)


@part
def _bed(w, h, mat="ru-blue"):
    """Switch panel: a plate with a raised lip."""
    g = prism(rect(w, h, 0.006, 1), 0.014, mat, c=0.002)
    return g.add(prism(rect(w - 0.016, h - 0.016, 0.004, 1), 0.0024, mat, c=0.001), place(0, 0, 0.014))


@part
def _dial(r=0.03):
    """A round gauge."""
    g = lathe([(r * 1.16, 0), (r * 1.16, 0.010), (r * 1.06, 0.013), (r, 0.013), (r, 0.006)], "black", 20)
    g.add(prism(circle(r, 16), 0.0004, "print-light", c=0, side=False), place(0, 0, 0.0055))
    return g


@part
def _needle(r=0.024):
    return prism(np.array([(-0.0014, -0.004), (0.0014, -0.004), (0.0003, r), (-0.0003, r)]), 0.0006, "black", c=0, back=False)


def gauge(g, x, y, z, r=0.03, unit="В", a=-40, top="30"):
    g.add(_dial(r), x, y, z)
    g.add(_needle(round(r * 0.8, 4)), x, y, z + 0.007, rz=a)
    g.label(unit, x, y - r * 0.45, z + 0.0064, h=r * 0.2, color=INK)
    for k, t in ((130, "0"), (0, str(int(int(top) / 2))), (-130, top)):
        q = math.radians(k + 90)
        g.label(t, x + math.cos(q) * r * 0.72, y + math.sin(q) * r * 0.72, z + 0.0064, h=r * 0.17, color=INK)


SWITCHES = ["НАСОС 1", "НАСОС 2", "ВЕНТ 1", "ВЕНТ 2", "СВЕТ 1", "СВЕТ 2", "ОБОГР", "СВЯЗЬ", "ТВ-1", "ТВ-2", "КУРС", "РЕЗЕРВ", "ГЖТ", "СКВ", "БВС", "КЛАПАН", "ДАТЧ", "ЗАПИСЬ", "ВВОД", "ПИТАН"]
KEYS = ["ВКЛ", "ОТКЛ", "АВТ", "РУЧ", "ОСН", "РЕЗ", "ТЕСТ", "СБРОС", "ОК", "НОРМА", "ОТКАЗ", "ДАВЛ", "ТЕМП", "КАНАЛ", "ПУСК", "СТОП"]


def switches(w, h, seed=0, mat="ru-blue", title="", nx=None, ny=None, live=None, n=None, names=None):
    """Rows of switches with their names, a few lamps. live: ids of the switches that work (the first ones), names: what is written under those."""
    R = rng(seed + 11)
    w, h = round(w, 3), round(h, 3)
    g = Group("switches")
    g.add(_bed(w, h, mat))
    z = 0.0164
    ny = ny or max(1, int((h - 0.05) / 0.052))
    nx = nx or max(2, int((w - 0.02) / 0.036))
    top = h / 2 - 0.022
    if title:
        g.label(title, 0, top + 0.004, z + 0.0004, h=0.0052, color=INK)
    if n is not None:
        g.label(str(n), -w / 2 + 0.03, top + 0.004, z + 0.0004, h=0.0052, color=INK)
    k = 0
    for j in range(ny):
        y = top - 0.028 - j * (h - 0.06) / max(1, ny)
        lamps = R.random() < 0.3
        for i in range(nx):
            x = -w / 2 + 0.026 + i * (w - 0.052) / max(1, nx - 1)
            if lamps:
                g.add(_capkey(0.017, 0.013, R.choice(("lit-white", "lit-white", "lit-green", "plastic-grey", "plastic-grey", "lit-amber"))), x, y, z)
                g.label(R.choice(KEYS), x, y, z + 0.0064, h=0.0028, color=INK)
            else:
                name = SWITCHES[(seed * 3 + k) % 20]
                if live and k < len(live):
                    name = names[k] if names else name
                    toggle(g, live[k], x, y, z, en(name))
                else:
                    g.add(_bat(), x, y, z, rz=0 if R.random() < 0.7 else 180)
                g.label(name, x, y - 0.0165, z + 0.0004, h=0.0028, color=INK)
                k += 1
    for s in (-1, 1):
        for q in (-1, 1):
            g.add(stud(0.0042), s * (w / 2 - 0.012), q * (h / 2 - 0.012), z)
    return g


def keyfield(w, h, nx, ny, seed=0, mat="ru-green", title="", lit=0.4):
    """A field of square lit keys, names on them."""
    R = rng(seed + 29)
    g = Group("keys")
    w, h = round(w, 3), round(h, 3)
    g.add(_bed(w, h, mat))
    z = 0.0164
    if title:
        g.label(title, 0, h / 2 - 0.016, z + 0.0004, h=0.0052, color=INK)
    a, b = (w - 0.03) / nx, (h - 0.045) / ny
    g.add(prism_flat(round(w - 0.024, 3), round(h - 0.04, 3), "black"), 0, -0.008, z)
    for j in range(ny):
        for i in range(nx):
            m = R.choice(("lit-white", "lit-white", "lit-green", "lit-amber", "lit-green", "lit-red")) if R.random() < lit else R.choice(("plastic-white", "plastic-grey", "plastic-white"))
            x, y = -w / 2 + 0.015 + (i + 0.5) * a, h / 2 - 0.029 - (j + 0.5) * b
            g.add(_capkey(round(a - 0.004, 4), round(b - 0.004, 4), m), x, y, z + 0.001)
            g.label(R.choice(KEYS), x, y, z + 0.0074, h=min(0.0036, a * 0.14), color=INK)
    return g


@part
def prism_flat(w, h, mat):
    return prism(rect(w, h), 0.001, mat, c=0, side=False)


@part
def _monitor(w, h, d):
    g = prism(rect(w + 0.05, h + 0.05, 0.012, 2), d, "ru-trim", c=0.004, holes=[rect(w, h, 0.008, 1)], hole_depth=0.012)
    return g.add(prism(rect(w, h), 0.0003, "glass-dark", c=0, side=False), place(0, 0, d - 0.012))


def monitor(page, w=0.17, h=0.128, d=0.05):
    g = Group("monitor")
    g.add(_monitor(w, h, d))
    g.screen(page, w - 0.006, h - 0.006, 0, 0, d - 0.0105)
    return g


# ---------------------------------------------------------------- cords, hoses, cables
def cord(a, b, sag=0.0, out=(0, 0, 1), mat="webbing", r=0.003):
    """Elastic cord between two hooks."""
    a, b, n = Vector(a), Vector(b), Vector(out)
    m = (a + b) / 2 + n * sag
    g = Group("cord")
    pts = [a, a.lerp(m, 0.5) + n * sag * 0.24, m, b.lerp(m, 0.5) + n * sag * 0.24, b] if sag else [a, b]
    g.add(unique(tube([tuple(p) for p in pts], r, mat, 6, smooth=False, cap=False), "cord", 0.5))
    for p, q in ((a, m), (b, m)):
        M = (p - q).to_track_quat("Z", "Y").to_matrix().to_4x4()
        M.translation = p
        g.add(_hook(), M=M)
    return g


@part
def _hook():
    g = tube([(0, 0, -0.008), (0, 0, 0.006), (0.004, 0, 0.014), (0.010, 0, 0.014), (0.012, 0, 0.004)], 0.0016, "steel", 5, smooth=False)
    return g.add(lathe([(0.0044, -0.014), (0.0044, 0.0), (0.002, 0.002)], "black", 6))


def hose(pts, r=0.055, mat="duct-ru", pitch=0.036, seg=12, ends=(True, True), smooth=0.05):
    """The segment's big ribbed air hoses."""
    g = Group("hose")
    P = catmull(pts, 0.05, 8, stiff=smooth)
    g.add(unique(tube(P, r, mat, seg, ripple=(pitch, r * 0.13), cap=False, smooth=False), "duct", 0.7))
    P = [Vector(p) for p in P]
    for k, d, e in ((0, P[1] - P[0], ends[0]), (-1, P[-2] - P[-1], ends[1])):
        if e:
            M = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
            M.translation = P[k]
            g.add(_coupling(r), M=M)
    return g


@part
def _coupling(r):
    return lathe([(r * 0.86, -0.012), (r * 1.14, -0.012), (r * 1.14, 0.004), (r * 1.05, 0.007), (r * 1.05, 0.04), (r * 0.98, 0.042)], "black", 16).add(lathe([(r * 0.9, 0.02), (r * 0.9, -0.012)], "void", 12))


@part
def wall_flange(r):
    """Where a hose goes into a wall: a round plate with its bolts, the hose's collar in the middle. z out of the wall."""
    g = lathe([(r * 1.62, 0), (r * 1.62, 0.006), (r * 1.55, 0.008), (r * 1.2, 0.008), (r * 1.2, 0.034), (r * 1.14, 0.038), (r * 0.9, 0.038)], "alu-cast", 24)
    for i in range(8):
        a = (i + 0.5) / 8 * 2 * math.pi
        g.add(prism(circle(0.005, 6), 0.004, "steel", c=0.001), place(math.cos(a) * r * 1.4, math.sin(a) * r * 1.4, 0.008))
    return g


@part
def hoop(r):
    """What a hose is tied to the wall with."""
    g = lathe([(r * 1.03, -0.012), (r * 1.06, 0), (r * 1.03, 0.012)], "webbing-black", 14)
    return g


def wire(pts, r=0.004, mat="cable-grey", ends=(True, True), tag=None, seed=0):
    """A cable with sockets at its ends."""
    return cable(pts, r, mat, 6, ends=ends, tags=[tag] if tag else None, seed=seed, res=0.4, turn=7)


# ---------------------------------------------------------------- bags, tanks, boxes
@functools.lru_cache(None)
def _sack(w, h, d, seed, piping, web):
    """The stuffed body with piping and two straps, once per size: colours are swapped where it is used."""
    from mathutils.bvhtree import BVHTree
    g = Group("sack")
    body = g.add(bag_body(w, h, d, "nomex", seed, 0.9, 0.034))
    skin = BVHTree.FromPolygons(body.geo.v[0].tolist(), body.geo.t[0].tolist(), all_triangles=True)

    def on(x, a, off):
        o, k = Vector((x, 0, d * 0.45)), Vector((0, math.cos(math.radians(a)), math.sin(math.radians(a))))
        hit, n, _, _ = skin.ray_cast(o + k * 2, -k)
        return (hit + n * off, n) if hit else (o + k * d * 0.5, k)
    for x in (-w * 0.28, w * 0.28):
        q = [on(x, a, 0.0022) for a in range(-12, 193, 12)]
        g.add(unique(strap([p for p, _ in q], 0.025, [tuple(n) for _, n in q], web, 0.0018, smooth=False), "strap", 0.6))
    if piping:
        for y in (-h * 0.33, h * 0.33):  # the seam: up one end, along the top, down the other
            q = []
            for a in np.linspace(172, 8, 24):
                o, k = Vector((0, y, d * 0.3)), Vector((math.cos(math.radians(a)) * w, 0, math.sin(math.radians(a)) * d * 1.4)).normalized()
                hit, n, _, _ = skin.ray_cast(o + k * 2, -k)
                if hit:
                    q.append(tuple(hit + n * 0.0014))
            g.add(unique(tube(q, 0.0035, piping, 5, smooth=False), "strap", 0.5))
    z = on(0, 90, 0)[0].z
    g.add(unique(strap([(-w * 0.28, 0, z - 0.004), (-w * 0.16, 0, z + 0.022), (w * 0.16, 0, z + 0.024), (w * 0.28, 0, z - 0.004)], 0.025, (0, 0, 1), web, 0.002, turn=14), "strap", 0.6))
    g.handhold((-w * 0.13, 0, z + 0.023), (w * 0.13, 0, z + 0.023), 0.008)
    p, n = on(w * 0.06, 62, 0.002)
    g.face = basis(p, (1, 0, 0), Vector(n).cross(Vector((1, 0, 0))))
    g.on, g.skin = on, lambda o, k: skin.ray_cast(o + k * 2, -k)[:2]
    return g


SIZES = [(0.42, 0.26, 0.2), (0.34, 0.3, 0.16), (0.5, 0.3, 0.22), (0.3, 0.22, 0.13), (0.62, 0.42, 0.26), (0.5, 0.46, 0.22)]


@functools.lru_cache(None)
def _tie(w, h, d, seed, piping, web, side):
    """A strap laid over that bag from fitting to fitting."""
    b = _sack(w, h, d, seed, piping, web)
    x = side * w * 0.36
    q = [b.on(x, a, 0.0045) for a in range(-6, 187, 12)]
    P = [(x, -h / 2 - 0.09, 0.006), (x, -h / 2 - 0.05, 0.010)] + [tuple(p) for p, _ in q][::-1] + [(x, h / 2 + 0.05, 0.010), (x, h / 2 + 0.09, 0.006)]
    N = [(0, 0, 1), (0, -0.4, 1)] + [tuple(n) for _, n in q][::-1] + [(0, 0.4, 1), (0, 0, 1)]
    return unique(strap(P, 0.028, N, "ru-amber", 0.002, smooth=False), "strap", 0.6)


@functools.lru_cache(None)
def _elastic(w, h, d, seed, piping, web):
    """An elastic cord pulled over that bag from end to end: it touches the bag only where a taut cord would."""
    b = _sack(w, h, d, seed, piping, web)
    y, P = h * 0.2, []
    ends = [Vector((s * (w / 2 + 0.045), y, -0.008)) for s in (-1, 1)]
    for a in np.linspace(176, 4, 60):
        k = Vector((math.cos(math.radians(a)) * w, 0, math.sin(math.radians(a)) * d * 1.4)).normalized()
        hit, n = b.skin(Vector((0, y, d * 0.3)), k)
        if hit:
            P.append(hit + n * 0.0085)
    hull = []
    for p in [ends[0]] + P + [ends[1]]:
        while len(hull) > 1 and (hull[-1].x - hull[-2].x) * (p.z - hull[-2].z) >= (hull[-1].z - hull[-2].z) * (p.x - hull[-2].x):
            hull.pop()
        hull.append(p)
    return unique(tube([tuple(p) for p in hull], 0.003, "webbing", 6, smooth=False, cap=False), "cord", 0.5), hull


def sack(size=0, mat="nomex", seed=0, text="", piping="webbing-black", web="webbing", tied=False):
    """A soft cargo bag. size: 0..5. tied: two straps hold it to the wall it lies on, or tied="cord": one elastic cord."""
    w, h, d = SIZES[size]
    b = _sack(w, h, d, seed % 2, piping, web)
    g = Group("bag")
    g.add(b, mats={"nomex": mat})
    if text:
        light = mat in ("nomex", "ru-linen", "ru-tan", "nomex-white")
        g.label(text, 0, 0, h=0.0105, color="#33404a" if light else "#e2ddcc", M=b.face)
    g.solid(w, h, d * 0.9)
    if tied == "cord":
        c, P = _elastic(w, h, d, seed % 2, piping, web)
        g.add(c)
        for p, q in ((P[0], P[1]), (P[-1], P[-2])):
            M = (p - q).to_track_quat("Z", "Y").to_matrix().to_4x4()
            M.translation = p
            g.add(_hook(), M=M)
    elif tied:
        for s in (-1, 1):
            g.add(_tie(w, h, d, seed % 2, piping, web, s), mats={"ru-amber": "ru-amber" if (s + seed) % 3 else "webbing"})
            for e in (-1, 1):
                g.add(_buckle(), s * w * 0.36, e * (h / 2 + 0.09), 0.002, rz=90 * e)
    return g


@part
def _tank(r=0.155, h=0.4):
    """Water container: a ribbed drum with a lid and two lugs."""
    p = [(0, 0), (r * 0.92, 0), (r, 0.012)]
    for k in range(4):
        z = 0.05 + k * (h - 0.11) / 4
        p += [(r, z), (r * 1.045, z + 0.009), (r * 1.045, z + 0.02), (r, z + 0.029)]
    p += [(r, h - 0.03), (r * 1.06, h - 0.026), (r * 1.06, h), (r * 0.94, h + 0.006), (r * 0.9, h - 0.006), (0, h - 0.006)]
    g = lathe(p, "ru-blue", 28)
    g.add(lathe([(0.03, h - 0.006), (0.03, h + 0.02), (0.022, h + 0.024), (0, h + 0.024)], "black", 12), place(r * 0.45, 0, 0))
    g.add(bar(rect(0.02, 0.012, 0.004, 1), r * 1.1, "steel", c=0.002), place(-r * 0.1, 0, h + 0.012))
    return g


def tank(text="ЭДВ № 1127\nТЕХНИЧЕСКАЯ ВОДА", mat="ru-blue", h=0.4):
    """Standing on z = 0, its lid towards you."""
    g = Group("tank")
    g.add(_tank(0.155, h), mats={"ru-blue": mat})
    g.label(text, -0.03, -0.06, h - 0.0055, h=0.0085, color=INK if mat != "black" else PALE)
    g.solid(0.31, 0.31, h)
    return g


def drum(L=0.4, r=0.15, mat="ru-white", text=""):
    """The same drum lying along x on a wall."""
    g = Group("drum")
    g.add(_tank(r, L), M=place(-L / 2, 0, r + 0.01, ry=90), mats={"ru-blue": mat})
    if text:
        g.label(text, 0, 0, h=0.012, color=INK, M=place(0, 0, r * 2 + 0.0115))
    g.solid(L, r * 2, r * 2)
    return g


@part
def _case(w, h, d, mat):
    return prism(rect(w, h, 0.008, 2), d, mat, c=0.004)


def unit(w=0.2, h=0.16, d=0.12, mat="ru-teal", title="БЛОК ПИТАНИЯ", seed=0, plugs=3):
    """An experiment's or a system's box on the wall."""
    R = rng(seed)
    g = Group("unit")
    w, h, d = round(w, 3), round(h, 3), round(d, 3)
    g.add(_case(w, h, d, mat))
    ink = INK if mat in ("ru-peach", "ru-linen", "ru-white", "alu", "alu-cast", "ru-lime", "ru-blue") else PALE
    g.label(title, 0, h / 2 - 0.018, d + 0.0004, h=0.0062, color=ink)
    for i in range(plugs):
        x = -w / 2 + 0.032 + i * (w - 0.064) / max(1, plugs - 1)
        g.add(R.choice((connector, connector, dust_cap))(0.0115), x, -h / 2 + 0.028, d)
    g.plugs = [(-w / 2 + 0.032 + i * (w - 0.064) / max(1, plugs - 1), -h / 2 + 0.028, d + 0.028) for i in range(plugs)]
    if h > 0.12:
        g.add(led(0.0024, R.choice(("led-green", "led-green", "led-amber"))), w / 2 - 0.02, h / 2 - 0.036, d)
        g.label(f"зав. № {R.randint(1000, 9999)}", -w * 0.18, -h * 0.13, d + 0.0004, h=0.0034, style="plate")
        for i in range(5):  # air slots, the raised plate, a knob with its scale
            g.add(prism_flat(round(w * 0.26, 3), 0.0032, "void"), w * 0.24, h / 2 - 0.05 - i * 0.0085, d - 0.0006)
        if plugs and h > 0.15 and w > 0.18:
            y = h / 2 - 0.058
            g.add(_turn(0.012, 0.014), -w * 0.30, y, d, rz=R.choice((-40, 0, 40)))
            g.label("ВЫКЛ    ВКЛ", -w * 0.30, y + 0.0195, d + 0.0004, h=0.0036, color=ink)
            g.add(_bat(), -w * 0.10, y, d)
            g.label("СЕТЬ", -w * 0.10, y - 0.0165, d + 0.0004, h=0.0036, color=ink)
    for i in range(plugs):
        g.label(f"Х{i + 1}", -w / 2 + 0.032 + i * (w - 0.064) / max(1, plugs - 1), -h / 2 + 0.0495, d + 0.0004, h=0.0036, color=ink)
    for s in (-1, 1):
        for q in (-1, 1):
            g.add(stud(0.005), s * (w / 2 - 0.012), q * (h / 2 - 0.012), d)
    g.solid(w, h, d)
    return g


@part
def _extinguisher():
    g = lathe([(0, -0.19), (0.05, -0.185), (0.062, -0.17), (0.062, 0.12), (0.05, 0.145)], "red-paint", 18)
    g.add(lathe([(0.0635, 0.075), (0.0635, 0.125)], "ru-blue", 18))
    g.add(lathe([(0.0635, 0.125), (0.0635, 0.15), (0.05, 0.17), (0.045, 0.21), (0.03, 0.225), (0, 0.225)], "plastic-white", 18))
    g.add(lathe([(0.064, -0.02), (0.0645, -0.005), (0.0645, 0.02), (0.064, 0.035)], "yellow-paint", 18))
    return g.moved(euler(-90))


def extinguisher(id=None):
    """ОКР-1 on its bracket: upright along y, in a yellow strap."""
    g = Group("extinguisher")
    g.add(tile(0.13, 0.34, "alu", 0.004, 0.012, 0.001))
    g.add(_extinguisher(), 0, 0, 0.072)
    g.label("ОГНЕТУШИТЕЛЬ", 0, -0.075, h=0.0105, color="#f4f0e6", M=place(0, -0.075, 0.1346, rz=90))
    g.label("ОКР-1", 0.0, 0.1, h=0.010, color="#f4f0e6", M=place(0, 0.1, 0.1366))
    g.solid(0.14, 0.42, 0.14)
    return g


def mask_box(seed=0):
    """Breathing mask in its case."""
    g = Group("mask")
    g.add(_case(0.27, 0.22, 0.13, "ru-blue"))
    g.add(tile(0.25, 0.012, "black", 0.003, 0, 0.0008), 0, 0.045, 0.13)
    for s in (-1, 1):
        g.add(lock(), s * 0.08, 0.045, 0.131)
    g.label("ИПК-1М", 0, 0.082, 0.1304, h=0.016, color=INK)
    g.label("ПРОТИВОГАЗ\nПРИ ПОЖАРЕ", 0, -0.03, 0.1304, style="danger", h=0.0095, w=0.14, hh=0.06)
    g.label("СРОК ГОДНОСТИ 04.2027", 0, -0.085, 0.1304, h=0.0045, color=INK)
    g.solid(0.27, 0.22, 0.13)
    return g


@part
def _camera(long):
    """Body and lens; long stretches the lens only."""
    z = lambda v: 0.06 + (v - 0.06) * long
    g = prism(rect(0.15, 0.105, 0.02, 2), 0.06, "plastic-black", c=0.006, back=True)
    g.add(prism(rect(0.06, 0.03, 0.008, 2, 0, 0.06), 0.05, "plastic-black", c=0.006, back=True))
    g.add(lathe([(r, z(v)) for r, v in ((0.041, 0.06), (0.041, 0.10), (0.044, 0.102), (0.044, 0.135), (0.04, 0.137), (0.04, 0.172), (0.034, 0.172), (0.03, 0.155))], "black", 24), place(0.012, -0.005, 0))
    g.add(lathe([(0.0446, z(0.108)), (0.0446, z(0.13))], "rubber", 24), place(0.012, -0.005, 0))
    return g.add(prism(circle(0.031, 18), 0.0003, "black-gloss", c=0, side=False), place(0.012, -0.005, z(0.156)))


def camera(long=1.0):
    g = Group("camera")
    g.add(_clamp(), 0, 0, 0)
    g.add(_camera(long), 0, 0, 0.06)
    return g


@part
def _book(h, t, mat):
    g = prism(rect(0.012 if t < 0.012 else t, h), 0.15, mat, c=0.0012)
    return g


def books(n=6, seed=0, titles=("БОРТОВАЯ\nДОКУМЕНТАЦИЯ",)):
    """Ring binders in a pocket, held by a cord: spines towards you."""
    R = rng(seed)
    g = Group("books")
    x = 0
    k = Group()
    for i in range(n):
        t = R.choice((0.016, 0.022, 0.03))
        m = R.choice(("ru-red-cloth", "ru-blue-cloth", "nomex-green", "print-light", "ru-vinyl", "ru-orange"))
        k.add(_book(0.21, t, m), x + t / 2, 0, 0)
        if t > 0.02:
            k.label(titles[i % len(titles)].split("\n")[0], 0, 0, h=0.0062, color=INK if m == "print-light" else PALE, M=place(x + t / 2, 0, 0.1504, rz=90))
        x += t + 0.0015
    g.add(k, -x / 2, 0, 0.004)
    g.add(tile(round(x + 0.03, 3), 0.1, "ru-linen-dark", 0.156, 0.004, 0.004), 0, -0.07, 0.002)
    g.add(cord((-x / 2 - 0.03, 0.04, 0.06), (x / 2 + 0.03, 0.04, 0.06), 0.105))
    g.w = x
    return g


# ---------------------------------------------------------------- paper and cloth on the walls
@part
def _leaf(w, h, k=0, mat="paper"):
    """A sheet, its lower edge standing off."""
    v = np.linspace(0, 1, 5)
    X, V = np.meshgrid(np.linspace(-w / 2, w / 2, 4), v, indexing="ij")
    Z = 0.0040 + (0.006 + 0.006 * k) * (1 - V) ** 2.2
    d = -(0.006 + 0.006 * k) * 2.2 * (1 - V) ** 1.2 / h
    N = np.stack([X * 0, -d, X * 0 + 1], 2)
    N /= np.linalg.norm(N, axis=2, keepdims=True)
    g = Geo()
    g.grid(np.stack([X, (V - 0.5) * h, Z], 2), N, np.stack([X, V * h], 2), mat)
    return g


NOTES = ["1. Закрыть клапан КВД, зафиксировать", "2. Проверить давление по МВ: норма 745±5", "3. Включить вентилятор ВПО-2", "4. Снять крышку панели 217, 4 замка", "5. Доложить в ЦУП на витке 3", "6. Записать показания счётчика", "7. Уложить кабели за поручень", "8. Протереть решётку салфеткой",
         "9. Сверить номера ЭДВ со складом", "10. Отключить СКВ-2, выждать 5 минут", "11. Осмотреть уплотнение люка", "12. Фото до и после работы"]


def leaf(title="РАСПОРЯДОК ДНЯ", w=0.13, h=0.18, seed=0, lines=9, start=0):
    """A printed page in Russian, taped at the top."""
    g = Group("leaf")
    g.add(_leaf(w, h, seed % 3))
    s = 0.0032
    top = h / 2 - 0.014
    tilt = lambda y: 0.0046 + (0.006 + 0.006 * (seed % 3)) * (0.5 - y / h) ** 2.2
    g.label(title, 0, top, tilt(top), h=0.0046, color=INK, w=w)
    for i in range(lines):
        t = NOTES[(start + i + seed * 2) % len(NOTES)]
        y = top - 0.013 - i * s * 2.7
        if y < -h / 2 + 0.01:
            break
        q = min(s, (w - 0.016) / (len(t) * 0.78))
        g.label(t, -w / 2 + 0.008 + len(t) * q * 0.39, y, tilt(y), h=q, color="#2a2a28")
    for x in (-w * 0.36, w * 0.36):
        g.add(prism_flat(0.032, 0.014, "tape-white"), x, h / 2 - 0.001, 0.0036, rz=x * 80)
    return g


@part
def _band(w, h, mat):
    return prism(rect(w, h), 0.0014, mat, c=0.0004)


def flag(w=0.15, h=0.1, bands=("nomex", "ru-blue-cloth", "ru-red-cloth")):
    """Small cloth flag of three bands: white, blue, red."""
    g = Group("flag")
    for i, m in enumerate(bands):
        g.add(_band(w, round(h / 3 + 0.0004, 4), m), 0, h / 3 - i * h / 3, 0)
    return g


def patch(text="ЗВЕЗДА", n="74", r=0.05, mat="ru-blue-cloth"):
    """A crew's own patch: a star over an orbit."""
    g = Group("patch")
    g.add(_disc(r, mat))
    a = np.arange(10) / 10 * 2 * math.pi + math.pi / 2
    q = np.where(np.arange(10) % 2 == 0, r * 0.42, r * 0.17)
    g.add(unique(prism(np.stack([np.cos(a) * q, np.sin(a) * q + r * 0.12], 1), 0.0006, "yellow-paint", c=0), "star", 0.4), 0, 0, 0.002)
    g.label(text, 0, -r * 0.52, 0.0024, h=r * 0.17, color=PALE)
    g.label(n, 0, r * 0.72, 0.0024, h=r * 0.17, color=PALE)
    return g


@part
def _disc(r, mat):
    return lathe([(r, 0), (r, 0.0014), (r * 0.94, 0.002), (0, 0.002)], mat, 24).add(lathe([(r * 1.0, 0.0012), (r * 0.985, 0.0028), (r * 0.94, 0.0026), (r * 0.935, 0.0018)], "webbing", 24))


@part
def portrait(k=0):
    """A photograph of somebody who never lived, drawn as flat shapes in three greys: k picks the face."""
    R = rng(k * 7 + 3)
    g = prism(rect(0.12, 0.16), 0.0012, "print-light", c=0)
    z = [0.0013]

    def flat(P, m):
        g.add(prism(np.asarray(P), 0.0002, m, c=0, side=False), place(0, 0, z[0]))
        z[0] += 0.0002
    el = lambda x, y, a, b, n=20, a0=0.0, a1=2 * math.pi: np.stack([x + a * np.cos(np.linspace(a0, a1, n, endpoint=a1 - a0 < 6.2)), y + b * np.sin(np.linspace(a0, a1, n, endpoint=a1 - a0 < 6.2))], 1)
    helmet = k % 4 == 1
    fw, fh = 0.0215 + 0.002 * R.random(), 0.029 + 0.003 * R.random()
    flat([(-0.052, -0.075), (0.052, -0.075), (0.05, -0.052), (0.038, -0.04), (0.012, -0.03), (-0.012, -0.03), (-0.038, -0.04), (-0.05, -0.052)], "print-mid" if helmet else "print-dark")
    if helmet:
        flat(el(0, 0.012, 0.043, 0.047, 24), "print-mid")
        flat(el(0, 0.010, 0.034, 0.038, 24), "print-dark")
    else:
        flat([(-0.013, -0.031), (0, -0.058), (0.013, -0.031)], "paper")
        flat([(-0.0035, -0.034), (-0.0045, -0.058), (0, -0.064), (0.0045, -0.058), (0.0035, -0.034)], "print-mid" if k % 2 else "print-dark")
        flat(el(0, 0.022, fw * 1.12, fh * 1.02, 20), "print-dark")
    flat([(-0.009, -0.035), (0.009, -0.035), (0.010, -0.012), (-0.010, -0.012)], "print-light")
    flat(el(0, 0.008, fw, fh, 22), "paper")
    flat(np.concatenate([el(0, 0.008, fw, fh, 12, -math.pi / 2, math.pi / 2), el(fw * 0.35, 0.008, fw * 0.45, fh * 0.92, 12, -math.pi / 2, math.pi / 2)[::-1]]), "print-light")
    if not helmet:
        flat(np.concatenate([el(0, 0.012, fw * 1.1, fh * 1.08, 12, 0.35, math.pi - 0.35), [(-fw * 0.72, 0.027 + 0.004 * (k % 3)), (-fw * 0.1, 0.030), (fw * 0.55, 0.029 + 0.003 * (k % 2))]]), "print-dark")
    for s in (-1, 1):
        flat(el(s * fw * 0.42, 0.0115, 0.0040, 0.0019, 8), "print-light")
        flat(el(s * fw * 0.42, 0.0112, 0.0018, 0.0018, 7), "print-dark")
        flat([(s * fw * 0.42 - 0.0055, 0.0162), (s * fw * 0.42 + 0.0055, 0.0162), (s * fw * 0.42 + 0.005, 0.0178), (s * fw * 0.42 - 0.005, 0.0180)], "print-dark")
    flat([(0.0006, 0.010), (0.0042, 0.0005), (0.0005, -0.0010), (-0.0022, 0.0000)], "print-light")
    flat([(-0.0072, -0.0076), (-0.002, -0.0070), (0.002, -0.0070), (0.0072, -0.0076 + 0.001 * (k % 2)), (0.0025, -0.0094), (-0.0025, -0.0094)], "print-mid")
    if k % 4 == 2:
        flat([(-0.0085, -0.0055), (0, -0.0035), (0.0085, -0.0055), (0.006, -0.0068), (-0.006, -0.0068)], "print-dark")
    return g


def framed(k=0):
    g = Group("portrait")
    g.add(prism_frame(0.134, 0.174, 0.008, 0.006, "ru-vinyl", 0.002, 0.0015))
    g.add(portrait(k), 0, 0, 0.0004)
    return g


# ---------------------------------------------------------------- round hatches
BORE, LIP = 0.012, 0.010  # how much wider a rim is than its tunnel, how far behind the wall the tunnel begins


@part(res=0.7)
def round_plate(w, h, r, mat, cy=0.0):
    """End wall with a round opening for a rim of radius r; its edge lies under the collar."""
    return prism(rect(w, h, 0, 1, 0, cy), 0.004, mat, c=0, side=False, z=-0.004, holes=[circle(r + 0.06, 48)], hole_depth=0)


@part
def _collar(r, d=0.06, mat="ru-white"):
    """The hatchway's rim, standing d out of the wall, and in it the bright seat for the cover's seal. The seat's bore is 12 mm wider than the
    tunnel and ends just behind the tunnel's lip, so the two never share a surface."""
    b = r + BORE
    g = lathe([(r + 0.115, 0), (r + 0.105, 0.016), (r + 0.075, 0.020), (r + 0.062, d - 0.006), (r + 0.055, d), (r + 0.036, d), (r + 0.036, d - 0.012)], mat, 48)
    g.add(lathe([(r + 0.038, d - 0.005), (b + 0.005, d - 0.005), (b, d - 0.010), (b, -LIP - 0.002)], "alu", 48))
    return g


@part
def throat(r, L, mat="ru-white", rim=True):
    """The tunnel behind a hatchway, z = 0 its near end, going back to −L. Each end turns out in a lip that meets the bore of the rim there
    (rim=False: a plain wall closes the far end)."""
    far = [(r, -L + LIP + 0.004), (r + 0.004, -L + LIP), (r + 0.022, -L + LIP)] if rim else [(r, -L)]
    return lathe([(r + 0.022, -LIP), (r + 0.004, -LIP), (r, -LIP - 0.004), (r, -L * 0.33), (r, -L * 0.66)] + far, mat, 48)


@part
def _catch():
    """One of the hooks round a hatchway."""
    g = prism(rect(0.042, 0.03, 0.004, 1), 0.02, "alu-cast", c=0.002)
    return g.add(prism(rect(0.016, 0.044, 0.004, 1, 0, -0.012), 0.012, "steel", c=0.002), place(0, 0, 0.02))


@part
def _skirt(r):
    """The ochre cloth gathered round a hatchway's rim."""
    n = 72
    a = np.linspace(0, 2 * math.pi, n + 1)
    k = np.linspace(0, 1, 5)
    A, T = np.meshgrid(a, k, indexing="ij")
    w = 1 + 0.25 * np.sin(A * 24) * np.sin(T * math.pi)
    rr = r + 0.112 + 0.095 * T
    z = 0.001 + 0.030 * np.sin(math.pi * (0.12 + 0.88 * T)) * w
    V = np.stack([np.cos(A) * rr, np.sin(A) * rr, z], 2)
    G = np.arange(A.size).reshape(A.shape)
    N = smooth_normals(V.reshape(-1, 3), _tri(np.stack([G[:-1, :-1], G[1:, :-1], G[1:, 1:], G[:-1, 1:]], -1).reshape(-1, 4))).reshape(V.shape)
    N[-1] = N[0] = (N[0] + N[-1]) / 2
    if N[:, :, 2].sum() < 0:
        N = -N
    g = Geo()
    g.grid(V, N, np.stack([A * r, T * 0.12], 2), "ru-ochre")
    return g


def rim(r=0.45, title="", d=0.06, mat="ru-white", ring="alu", cloth=False):
    """Hatchway: collar, catches all round, its sign."""
    g = Group("rim")
    g.add(_collar(r, d, mat))
    if cloth:
        g.add(_skirt(r))
    for i in range(8):
        a = math.radians(i * 45 + 22.5)
        g.add(_catch(), math.cos(a) * (r + 0.092), math.sin(a) * (r + 0.092), 0.012, rz=i * 45 + 22.5 - 90)
    for a in range(4):
        t = math.radians(a * 90 + 45)
        n = Vector((math.cos(t), math.sin(t), 0))
        s = Vector((-n.y, n.x, 0))
        g.handhold(n * (r + 0.03) - s * 0.16 + Vector((0, 0, d)), n * (r + 0.03) + s * 0.16 + Vector((0, 0, d)), 0.014, -n * 0.7 + Vector((0, 0, 0.7)), "edge")
    if title:
        g.label(title, 0, r + 0.155, 0.0005, h=0.03, color=INK)
    return g


@part(res=1.1)
def _lid(r, mat):
    """The hatch's cover: a shallow dish, a stiff rim, spokes, a hub."""
    g = lathe([(r + 0.03, -0.004), (r + 0.03, 0.026), (r + 0.022, 0.034), (r - 0.02, 0.034), (r - 0.032, 0.022), (r * 0.7, 0.034), (r * 0.35, 0.046), (0.09, 0.05), (0.082, 0.072), (0, 0.072)], mat, 48)
    g.add(lathe([(0, 0.0), (r - 0.01, 0.0), (r - 0.005, -0.004), (r + 0.03, -0.004)], mat, 48))
    for i in range(6):
        g.add(prism(rect(r - 0.12, 0.022, 0.003, 1, (r - 0.12) / 2 + 0.085, 0), 0.026, mat, c=0.004), euler(0, 0, i * 60) @ place(0, 0, 0.026))
    return g


@part
def _wheel():
    """Drive handle: a bar with two knobs."""
    g = prism(rect(0.21, 0.026, 0.012, 2), 0.014, "ru-rail", c=0.003, back=True)
    g.add(lathe([(0.02, 0), (0.02, 0.022), (0.014, 0.027), (0, 0.027)], "steel", 14))
    for s in (-1, 1):
        g.add(lathe([(0.008, 0.012), (0.008, 0.02), (0.014, 0.024), (0.0155, 0.05), (0.012, 0.058), (0, 0.058)], "black", 12), place(s * 0.088, 0, 0))
    return g


def cover(id, r=0.45, mat="ru-white", back="", text="ЛЮК ЗАКРЫВАТЬ\nПРИ РАЗГЕРМЕТИЗАЦИИ", use=None):
    """A hatch cover about its own middle, its face towards you."""
    g = Group("cover")
    g.add(_lid(r, mat))
    g.control(f"{id}:drive", "crank", _wheel(), 0, 0, 0.072, rz=20, axis=(0, 0, -1), range=(0, 360), value=0, shape="wrap", at=(0.088, 0, 0.04), out=(0, 0, 1), along=(0, 0, 1), radius=0.0145, label="Hatch drive", use=use or id)
    g.add(_valve(), r * 0.55, r * 0.5, 0.034)
    g.control(f"{id}:kvd", "knob", _turn(0.022, 0.026, "ru-rail"), r * 0.55, r * 0.5, 0.072, axis=(0, 0, -1), range=(0, 90), detents=[0, 90], value=0, shape="turn", at=(0, 0, 0.016), out=(0, 0, 1), along=(0, 0, 1), radius=0.022, label="Pressure valve")
    g.label("КВД", r * 0.55, r * 0.5 - 0.062, 0.0402, h=0.012, color=INK)
    g.label("ОТКР ↺    ↻ ЗАКР", 0, -0.165, 0.0478, h=0.011, color=INK)
    g.label(text, 0, -r * 0.62, 0.0412, h=0.013, color="#8e1d16")
    g.add(rail(0.24), 0, r * 0.62, 0.034)
    if back:  # its other side, seen when it stands open
        B = place(0, 0, -0.004, ry=180)
        g.add(_lid_back(r), M=B)
        g.label(back, 0, 0, h=0.019, color=INK, M=B @ place(0, r * 0.7, 0.0035))
        g.label("НЕ ПОВРЕДИ УПЛОТНЕНИЕ", 0, 0, h=0.010, color="#8e1d16", M=B @ place(0, -r * 0.62, 0.0035))
        g.add(_wheel(), M=B @ place(0, 0, 0.03, rz=35))
    return g


@part
def _lid_back(r):
    g = lathe([(r + 0.026, 0.0), (r + 0.024, 0.008), (r + 0.012, 0.008), (r + 0.010, 0.0)], "rubber", 48)
    g.add(lathe([(r - 0.03, 0.0), (r - 0.034, 0.012), (r - 0.05, 0.012), (r - 0.054, 0.003), (0.13, 0.003), (0.12, 0.016), (0.05, 0.018), (0.05, 0.03), (0, 0.03)], "ru-white", 44))
    for i in range(8):
        a = i * 45 + 22.5
        g.add(prism(rect(r - 0.19, 0.016), 0.010, "ru-white", c=0.002), euler(0, 0, a) @ place(r / 2 + 0.035, 0, 0.002))
        g.add(prism(rect(0.05, 0.028, 0.005, 1), 0.020, "alu-cast", c=0.002), euler(0, 0, a) @ place(r - 0.05, 0, 0.003))
    return g


@part
def _valve():
    return lathe([(0.04, 0), (0.04, 0.01), (0.03, 0.016), (0.028, 0.038), (0, 0.038)], "alu-cast", 18)


def hatch(g, id, M, r=0.45, d=0.06, open_=115, label="", to="", mat="ru-white", cloth=False, back="ЛЮК"):
    """A hatchway that can be shut: rim on the wall at M (z into the module), the cover on a hinge at its left. id: 'hatch:…'.
    For the bake it stands open but half a metre clear of the wall it folds back to: flat against it, its shadow would stay there, black, when it
    is shut. (The game goes by the angle alone, so open is still where its own light was baked.)"""
    g.add(rim(r, to, d, mat, cloth=cloth), M=M)
    x = r + 0.075
    q = Group("door")
    q.add(cover(id, r, mat, back=back), x, 0, 0.0)
    for y in (-0.13, 0.13):
        q.add(tile(0.12, 0.05, "alu-cast", 0.024, 0.008, 0.003), 0.045, y, 0.004)
        g.add(tile(0.075, 0.06, "alu-cast", d + 0.012, 0.006, 0.003), M=M @ place(-x - 0.03, y, 0))
    for y in (-0.13, 0.13):
        q.add(_pin(), 0, y, 0.014)
    H = M @ place(-x, 0, d + 0.006)
    g.control(id, "door", q, M=H, axis=(0, -1, 0), range=(0, open_), value=0, shape="wrap", at=(x * 1.9, 0, 0.05), out=(0, 0, 1), along=(0, 1, 0), radius=0.012, label=label, baked=M @ place(-x + 0.5, 0, d + 0.006) @ Matrix.Rotation(math.radians(-open_), 4, "Y"))


@part
def _pin():
    return bar(circle(0.013, 10), 0.075, "steel", c=0.002).moved(euler(0, 0, 90))


def port(id, to, r=0.42, mat="ru-white", d=0.05, cloth=False):
    """A docking port with its hatch shut."""
    g = Group("port")
    g.add(rim(r, to, d, mat, cloth=cloth))
    g.add(cover(id, r, mat, text="СТЫК ЗАКРЫТ\nНЕ ОТКРЫВАТЬ"), 0, 0, d - 0.006)
    return g


# ---------------------------------------------------------------- portholes
@part
def _port_ring(r, mat="ru-trim"):
    g = lathe([(r + 0.06, 0), (r + 0.06, 0.012), (r + 0.052, 0.018), (r + 0.014, 0.018), (r + 0.006, 0.012), (r, 0.010), (r, -0.05)], mat, 40)
    g.add(lathe([(r, -0.05), (r - 0.012, -0.052), (r - 0.014, -0.075), (r - 0.012, -0.16)], "black-anod", 40))
    return g


def porthole(id, r=0.2, n=8, lid=True, title="ИЛЛЮМИНАТОР", side=1, open_=150):
    """A round window with its bolts, and the cover folded back on its hinge. Needs a real hole of radius r + 0.02 in what it stands on."""
    g = Group("porthole")
    g.add(_port_ring(r))
    g.glass(circle(r - 0.008, 32), 0, 0, -0.066)
    for i in range(8):
        a = (i + 0.5) / 8 * 2 * math.pi
        g.add(stud(0.0065), math.cos(a) * (r + 0.034), math.sin(a) * (r + 0.034), 0.018)
    g.label(f"{title} № {n}", 0, -r - 0.085, 0.0004, h=0.009, color=INK)
    if lid:
        q = Group()
        q.add(_shutter(r), side * -(r + 0.052), 0, 0)
        g.control(id, "door", q, side * (r + 0.07), 0, 0.022, axis=(0, side, 0), range=(0, 170), detents=[0, 170], value=open_, shape="wrap", at=(side * -(2 * r + 0.02), 0, 0.012), out=(0, 0, 1), along=(0, 1, 0), radius=0.01, label="Window cover",
                  baked=place(side * (r + 0.07), 0, 0.022, ry=side * open_))
        for y in (-0.05, 0.05):
            g.add(tile(0.03, 0.03, "steel", 0.022, 0.003, 0.002), side * (r + 0.075), y, 0.0)
    return g


@part
def _shutter(r):
    g = lathe([(r + 0.03, 0), (r + 0.03, 0.006), (r + 0.02, 0.012), (r * 0.8, 0.013), (r * 0.72, 0.020), (0, 0.020)], "ru-white", 32)
    g.add(lathe([(0, 0), (r + 0.03, 0)], "ru-trim", 24))
    return g.add(tube([(-r * 0.7, -0.04, 0.016), (-r * 0.7, -0.03, 0.045), (-r * 0.7, 0.03, 0.045), (-r * 0.7, 0.04, 0.016)], 0.005, "steel", 6, smooth=False, cap=False))


# ---------------------------------------------------------------- door frames with grey rubber trim
@part(res=0.6)
def trim(w, h, r=0.12, b=0.03, mat="ru-trim"):
    return prism(rect(w + 2 * b, h + 2 * b, r + b, 5), 0.024, mat, c=0.006, holes=[rect(w, h, r, 5)], hole_depth=0.06)


@part
def _scene(k):
    """A small colour photograph: sky, land, water, something standing there."""
    R = rng(k * 3 + 1)
    g = prism(rect(0.1, 0.075), 0.0008, "paper", c=0)
    z = [0.0009]

    def flat(P, m):
        g.add(prism(np.asarray(P, float), 0.00015, m, c=0, side=False), place(0, 0, z[0]))
        z[0] += 0.00015
    x0, x1, y0, y1 = -0.046, 0.046, -0.0335, 0.0335
    hz = R.uniform(-0.008, 0.008)
    flat([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], ("ru-blue", "print-light", "ru-teal")[k % 3])
    ridge = [(x0, hz)] + [(x0 + (i + 1) * 0.0115, hz + R.uniform(0.002, 0.014)) for i in range(7)] + [(x1, hz)]
    flat([(x0, y0), (x1, y0)] + ridge[::-1], ("nomex-green", "ru-green", "print-mid")[k % 3])
    flat([(x0, y0), (x1, y0), (x1, hz - 0.014), (x0, hz - 0.011)], ("ru-deck", "ru-tan", "ru-blue-cloth")[(k // 2) % 3])
    if k % 2:   # a house
        a = R.uniform(-0.02, 0.012)
        flat([(a, hz - 0.012), (a + 0.018, hz - 0.012), (a + 0.018, hz + 0.001), (a, hz + 0.001)], "ru-vinyl")
        flat([(a - 0.003, hz + 0.001), (a + 0.021, hz + 0.001), (a + 0.009, hz + 0.011)], "ru-rust")
    else:       # people
        for i in range(2 + k % 3):
            a = -0.022 + i * 0.015
            h = 0.02 + 0.004 * ((i * 7 + k) % 3)
            flat([(a - 0.005, y0 + 0.002), (a + 0.005, y0 + 0.002), (a + 0.0055, y0 + h), (a - 0.0055, y0 + h)], ("ru-red-cloth", "ru-blue-cloth", "nomex", "ru-orange")[(i + k) % 4])
            t = np.linspace(0, 2 * math.pi, 9)[:-1]
            flat(np.stack([a + 0.0036 * np.cos(t), y0 + h + 0.0045 + 0.0044 * np.sin(t)], 1), "ru-peach")
    return g


def photo(k):
    g = Group("photo")
    g.add(_scene(k), 0, 0, 0.0035)
    g.add(prism_flat(0.02, 0.01, "tape-white"), 0, 0.037, 0.0042, rz=(k * 7) % 9 - 4)
    return g


def net_pocket(w, h, seed=0):
    """A cloth pocket with an elastic top and things looking out of it."""
    R = rng(seed + 71)
    g = Group("pocket")
    n = 4
    for i in range(n):
        a = w / n * R.uniform(0.6, 0.85)
        b = h * R.uniform(0.75, 1.15)
        g.add(tile(round(a, 3), round(b, 3), R.choice(("print-light", "ru-blue-cloth", "nomex", "ru-orange", "foil", "nomex-green")), 0.018, 0.006, 0.003), -w / 2 + (i + 0.5) * w / n, b / 2 - h / 2 + 0.01, 0.002)
    g.add(padded(w, round(h * 0.72, 3), "ru-linen-dark", seed % 7, 0.012), 0, -h * 0.14, 0.018)
    g.add(velour(w, 0.02, "webbing-black"), 0, h * 0.2, 0.029)
    return g


@part
def _fan():
    """Portable fan: a ring, a grille of three hoops, five blades, a motor."""
    g = lathe([(0.105, 0.02), (0.105, 0.075), (0.098, 0.08), (0.092, 0.075), (0.092, 0.02), (0.098, 0.015), (0.105, 0.02)], "ru-rust", 26)
    for r in (0.03, 0.05, 0.072):
        g.add(lathe([(r + 0.0014, 0.077), (r, 0.0785), (r - 0.0014, 0.077)], "steel", 20))
    for i in range(4):
        g.add(prism(rect(0.19, 0.003), 0.003, "steel", c=0, z=0.0745), euler(0, 0, i * 45))
    for i in range(5):
        g.add(prism(rect(0.055, 0.045, 0.012, 2, 0.055, 0), 0.0015, "black", c=0, back=True), euler(0, 0, i * 72) @ place(0, 0, 0.045, rx=28))
    g.add(lathe([(0.026, 0.02), (0.026, 0.06), (0.015, 0.066), (0, 0.066)], "black", 14))
    g.add(prism(rect(0.03, 0.03), 0.022, "black", c=0.002))
    return g


def fan():
    g = Group("fan")
    g.add(_fan())
    return g


@part(res=0.9)
def arc(r, a0, a1, L, mat, puff=0.012, seed=0):
    """A cloth panel on the inside of a drum of radius r, lying along z."""
    na, nl = max(4, round(math.radians(a1 - a0) * r / 0.09)), max(4, round(L / 0.12))
    a = np.radians(np.concatenate([[a0, a0 + 0.4], np.linspace(a0 + 2.2, a1 - 2.2, na), [a1 - 0.4, a1]]))
    z = np.concatenate([[-L / 2, -L / 2 + 0.008], np.linspace(-L / 2 + 0.04, L / 2 - 0.04, nl), [L / 2 - 0.008, L / 2]])
    Q, Z = np.meshgrid(a, z, indexing="ij")
    e = np.minimum(np.minimum(Q - a[0], a[-1] - Q) * r, L / 2 - abs(Z))
    d = np.where(e < 1e-6, 0, 0.006) + puff * np.clip(e / 0.06, 0, 1) ** 0.5
    rr = r - d
    V = np.stack([np.sin(Q) * rr, -np.cos(Q) * rr, Z], 2)
    G = np.arange(Q.size).reshape(Q.shape)
    N = smooth_normals(V.reshape(-1, 3), _tri(np.stack([G[:-1, :-1], G[1:, :-1], G[1:, 1:], G[:-1, 1:]], -1).reshape(-1, 4))).reshape(V.shape)
    if (N[:, :, :2] * V[:, :, :2]).sum() > 0:
        N = -N
    g = Geo()
    g.grid(V, N, np.stack([Q * r, Z], 2), mat)
    return g

# ---------------------------------------------------------------- Zarya's rails and straps
@part(res=0.7)
def _bent(L, high, mat):
    """A tube bent down to the wall at both ends, two yellow bands at each bend."""
    r = 0.0135
    h = L / 2
    g = tube(catmull([(-h, 0, 0.004), (-h + 0.012, 0, high * 0.55), (-h + 0.055, 0, high * 0.97), (-h + 0.1, 0, high), (h - 0.1, 0, high), (h - 0.055, 0, high * 0.97), (h - 0.012, 0, high * 0.55), (h, 0, 0.004)], 0.02, 16, stiff=0.03), r, mat, 10, smooth=False)
    for s in (-1, 1):
        for x in (0.115, 0.145):
            g.add(lathe([(r + 0.0004, -0.007), (r + 0.0007, 0), (r + 0.0004, 0.007)], "yellow-paint", 10), place(s * (h - x), 0, high, ry=90))
        g.add(prism(rect(0.05, 0.044, 0.008, 1), 0.007, mat, c=0.0015), place(s * (h + 0.004), 0, 0))
        g.add(stud(0.005).geo, place(s * (h + 0.021), 0, 0.007))
    return g


def bent(L=0.5, high=0.085, mat="ru-tube"):
    """Zarya's handrail along x."""
    g = Group("bent")
    L = round(L, 3)
    g.add(_bent(L, high, mat))
    g.handhold((-L / 2 + 0.1, 0, high), (L / 2 - 0.1, 0, high), 0.0135)
    return g


@part
def _buckle():
    """Black end fitting of a strap."""
    g = prism(rect(0.034, 0.034, 0.005, 1), 0.008, "black", c=0.0015)
    g.add(prism(rect(0.012, 0.042, 0, 1, -0.012, 0), 0.013, "black", c=0.0015))
    return g.add(prism(circle(0.0045, 6, 0.007, 0), 0.0015, "steel", c=0, z=0.008))


@part
def _belt_flat(L, w, mat):
    return prism(rect(L, w), 0.0022, mat, c=0.0005)


def belt(L, mat="webbing", w=0.025):
    """A webbing strap drawn flat over panels, a fitting at each end."""
    g = Group("belt")
    g.add(_belt_flat(round(L - 0.03, 3), w, mat), 0, 0, 0.005)
    for s in (-1, 1):
        g.add(_buckle(), s * L / 2, 0, 0, rz=0 if s > 0 else 180)
    return g


def lashing(pts, mat="ru-amber", w=0.03, seed=0):
    """A strap over cargo, from fitting to fitting: points in the wall's frame, z out."""
    g = Group("lashing")
    P = catmull([Vector(p) for p in pts], 0.05, 9, stiff=0.05)
    P = [Vector(p) for p in P]
    N = []
    for i in range(len(P)):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        n = Vector((0, 0, 1)) - t * t.z
        N.append(tuple(n.normalized() if n.length > 0.05 else Vector((0, 0, 1))))
    g.add(unique(strap([tuple(p) for p in P], w, N, mat, 0.002, smooth=False), "strap", 0.6))
    for a, b in ((P[0], P[1]), (P[-1], P[-2])):
        d = b - a
        g.add(_buckle(), a.x, a.y, a.z - 0.002, rz=math.degrees(math.atan2(-d.y, -d.x)))
    return g


@part
def _shelf(w, d):
    g = prism(rect(w, d, 0.012, 3), 0.01, "alu", c=0.002, back=True)
    for s in (-1, 1):
        P = np.array([(0, 0), (d * 0.85, 0), (0, -0.16)])
        g.add(prism(P, 0.004, "alu", c=0, back=True), place(s * (w / 2 - 0.03), d / 2, 0) @ basis((0, 0, 0), (0, -1, 0), (0, 0, 1)))
    return g


def shelf(q, x, y, w, d):
    """A shelf out from the wall, its top at y."""
    q.add(_shelf(w, d), M=place(x, y - 0.01, d / 2 + 0.012, rx=-90))


# ---------------------------------------------------------------- small things crews leave everywhere
@part(res=0.9)
def _towel(w, h, mat, seed):
    """Cloth over a rail: gathered at the top, folds deepening downwards."""
    x, y = np.linspace(-1, 1, 25), np.linspace(0, 1, 13)
    X, Y = np.meshgrid(x, y, indexing="ij")
    P = np.stack([X * 3 + seed * 5, Y * 1.5, X * 0], 2).reshape(-1, 3)
    n = noise3(P, seed).reshape(X.shape)
    Z = 0.026 + 0.004 * Y + (0.004 + 0.016 * Y) * (np.sin(X * 7 + seed + 0.8 * n) * 0.6 + n * 0.5)
    top = Y < 0.03
    Z = np.where(top, 0.036, Z)
    V = np.stack([X * w / 2 * (1 - 0.16 * Y) + 0.012 * n * Y, -Y * h * (1 - 0.012 * np.abs(n)), np.maximum(Z, 0.004)], 2)
    G = np.arange(X.size).reshape(X.shape)
    N = smooth_normals(V.reshape(-1, 3), _tri(np.stack([G[:-1, :-1], G[1:, :-1], G[1:, 1:], G[:-1, 1:]], -1).reshape(-1, 4))).reshape(V.shape)
    if N[:, :, 2].sum() < 0:
        N = -N
    g = Geo()
    g.grid(V, N, np.stack([X * w / 2, Y * h], 2), mat)
    return g


def towel(w=0.3, h=0.42, mat="nomex", seed=0):
    """Hung from a bar of its own: y = 0 at the bar."""
    g = Group("towel")
    g.add(_towel(w, h, mat, seed))
    g.add(_post(round(w + 0.06, 3), 0.005, "steel"), 0, 0, 0.032)
    for s in (-1, 1):
        g.add(tile(0.016, 0.022, "black", 0.036, 0.003, 0.002), s * (w / 2 + 0.024), 0, 0)
    return g


@part
def _objective(k):
    L, r = ((0.16, 0.040), (0.10, 0.036), (0.24, 0.048), (0.13, 0.046))[k % 4]
    g = lathe([(r * 0.8, 0), (r * 0.8, 0.012), (r, 0.018), (r, L * 0.4), (r * 1.06, L * 0.42), (r * 1.06, L * 0.62), (r, L * 0.64), (r, L * 0.8), (r * 1.1, L * 0.82), (r * 1.1, L), (r * 0.98, L), (r * 0.9, L * 0.86), (0, L * 0.85)], "plastic-black", 20)
    g.add(lathe([(r * 1.064, L * 0.45), (r * 1.064, L * 0.59)], "rubber", 20))
    return g.add(lathe([(r * 1.003, L * 0.7), (r * 1.003, L * 0.715)], "yellow-paint" if k % 2 else "red-paint", 20))


def lens(k=0):
    """A camera lens stuck to the wall by its cap, standing out."""
    g = Group("lens")
    g.add(tile(0.06, 0.06, "velcro-black", 0.004, 0.004, 0.001))
    g.add(_objective(k), 0, 0, 0.003)
    return g


@part
def _headset():
    a = np.radians(np.linspace(-20, 200, 22))
    g = strap([(math.cos(t) * 0.082, math.sin(t) * 0.09, 0.045) for t in a], 0.022, [(math.cos(t), math.sin(t), 0) for t in a], "black", 0.004, smooth=False)
    for s in (-1, 1):
        g.add(lathe([(0.0, -0.03), (0.02, -0.03), (0.038, -0.022), (0.042, -0.012), (0.036, 0.0), (0.034, 0.014), (0, 0.018)], "plastic-black", 16), place(s * 0.082, -0.035, 0.045, ry=90 * s))
    g.add(tube([(-0.09, -0.04, 0.05), (-0.085, -0.09, 0.07), (-0.05, -0.115, 0.085), (-0.03, -0.12, 0.088)], 0.003, "steel-dark", 6, smooth=False))
    return g.add(lathe([(0, -0.012), (0.007, -0.01), (0.007, 0.01), (0, 0.012)], "rubber", 8), place(-0.024, -0.121, 0.088, ry=90))


def headset():
    """Hung on a hook by its band, the lead in a loop."""
    g = Group("headset")
    g.add(_headset(), 0, -0.095, 0)
    g.add(tile(0.02, 0.03, "black", 0.07, 0.004, 0.002), 0, -0.012, 0)
    g.add(wire([(0.09, -0.16, 0.045), (0.09, -0.24, 0.04), (0.02, -0.33, 0.03), (-0.06, -0.27, 0.03), (-0.02, -0.2, 0.035), (0.08, -0.26, 0.03), (0.13, -0.34, 0.03)], 0.0024, "cable-black", (False, True)))
    return g


@part
def _bottle(k):
    r, h = ((0.026, 0.15), (0.03, 0.12), (0.022, 0.17))[k % 3]
    m = ("print-light", "nomex-green", "ru-orange", "plastic-blue")[k % 4]
    g = lathe([(0, 0), (r * 0.9, 0), (r, 0.006), (r, h * 0.7), (r * 0.8, h * 0.8), (r * 0.42, h * 0.86), (r * 0.42, h)], m, 14)
    return g.add(lathe([(r * 0.5, h * 0.88), (r * 0.5, h * 1.02), (r * 0.42, h * 1.04), (0, h * 1.04)], "plastic-red" if k % 2 else "plastic-white", 12))


@part
def _wipes(k):
    """A soft pack of wipes with its lid."""
    m = ("plastic-white", "ru-blue-cloth", "nomex-green")[k % 3]
    g = padded.__wrapped__(0.2, 0.11, m, k, 0.03)
    return g.add(prism(rect(0.09, 0.05, 0.02, 3), 0.008, ("plastic-blue", "plastic-white", "yellow-paint")[k % 3], c=0.002), place(0, 0, 0.034))


def bottles(n=4, seed=0):
    """Bottles and tubes in a row behind an elastic."""
    g = Group("bottles")
    for i in range(n):
        g.add(_bottle(i + seed), (i - (n - 1) / 2) * 0.066, -0.07, 0.033, rx=-90)
    w = n * 0.066
    g.add(cord((-w / 2 - 0.02, 0.0, 0.004), (w / 2 + 0.02, 0, 0.004), 0.064, mat="webbing-black"))
    return g


def wipes(k=0):
    g = Group("wipes")
    g.add(_wipes(k))
    g.label(("САЛФЕТКИ ВЛАЖНЫЕ", "ПОЛОТЕНЦЕ ВЛАЖНОЕ", "ДЕЗИНФЕКЦИЯ")[k % 3], 0, -0.038, 0.0355, h=0.0075, color=INK if k % 3 == 0 else PALE)
    return g


def rack(w, h, n, seed):
    """Containers with rations in a yellow frame: rows of blue and red lids."""
    R = rng(seed)
    g = Group("rack")
    g.add(tile(w, h, "ru-linen-dark", 0.001, 0, 0), 0, 0, -0.05, res=0.2)
    nx, ny = max(1, round(w / 0.17)), max(2, round(h / 0.2))
    a, b = (w - 0.03) / nx, (h - 0.03) / ny
    for i in range(nx):
        for j in range(ny):
            x, y = -w / 2 + 0.015 + (i + 0.5) * a, h / 2 - 0.015 - (j + 0.5) * b
            m = R.choice(("ru-teal", "ru-teal", "ru-orange", "ru-teal", "alu"))
            g.add(tile(round(a - 0.016, 3), round(b - 0.02, 3), m, 0.055, 0.006, 0.004), x, y, -0.05)
            g.add(tile(round(a - 0.05, 3), 0.05, "paper", 0.0008, 0, 0), x, y + b * 0.16, 0.005)
            g.label(f"РАЦИОН\n{seed % 20 + j}-{i + 1}", x, y + b * 0.16, 0.0063, h=0.0095, color=INK)
            g.add(grip(), x, y - b * 0.22, 0.004, rz=90)
    for x in [-w / 2 + 0.012 + i * a + 0.003 * (i > 0) for i in range(nx + 1)]:
        g.add(tile(0.018, h, "yellow-paint", 0.016, 0.002, 0.002), min(x, w / 2 - 0.012), 0, 0)
    for j in range(ny + 1):
        g.add(tile(w, 0.014, "yellow-paint", 0.012, 0.002, 0.002), 0, h / 2 - 0.01 - j * (h - 0.02) / ny, 0)
    return g


@part(res=0.2)
def backing(w, h, holes=(), mat="ru-linen-dark"):
    """A dark sheet behind the joint of two panels, wider than the joint: x to w / 2, y to h / 2, its face at z = 0."""
    return prism(rect(w, h, 0, 1), 0.001, mat, c=0, side=False, z=-0.001, holes=[rect(*q) for q in holes], hole_depth=0)


def seam(g, x, y, z0, z1, mat="ru-trim", b=0.034):
    """Bead along a corner of the hull, so nothing shows between two walls."""
    g.add(bar(rect(b, b, 0.006, 1), round(z1 - z0, 3), mat, c=0), M=Matrix.Translation((x, y, (z0 + z1) / 2)) @ euler(0, 90, 0), res=0.4)
