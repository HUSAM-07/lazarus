"""Zarya. A long square corridor (z = -17.2 aft to -5.4) behind numbered panels, half filled with cargo: bags, water drums, metal cans under
straps, two air hoses the whole way. The forward hatch and its tunnel (to z = -4.6) belong to it, the aft one is Zvezda's.
On the port wall x runs aft, on the starboard wall and the deck it runs forward. The ids of what the systems use are the old ones."""
import math
import numpy as np
from mathutils import Matrix, Vector
from kit import gear, russian as ru, structure as st
from kit.geo import basis, circle, euler, lathe, place, prism, rect
from kit.parts import cable, coil, connector, led
from kit.scene import Group, part, rng, unique
from kit.soft import net, zipbag

A, B, N = -17.2, -5.4, 8
P = (B - A) / N
W = 0.95
END = -4.6
TEXEL = 0.0055
SIZE = 2048
ROOM = ((-W, -W, A), (W, W, B))
AIR = ((-0.88, -0.88, -17.15), (0.88, 0.88, -4.65))
CELL = 0.15
LIN, LIME, WHITE, PEACH = "ru-linen", "ru-lime", "ru-white", "ru-peach"


def wall(side, u):
    return st.wall(side, u, w=W, h=W)


def bay(i):
    return A + (i + 0.5) * P


def build():
    g = Group("fgb")
    walls(g)
    seams(g)
    ends(g)
    control(g)
    cargo(g)
    hoses(g)
    small(g)
    g.point("fgb:rs-control:0", "rs-control", "Zarya control panel", (-0.4, 0, bay(7)))
    g.point("port:fgb-nadir", "port", "Rassvet MRM-1", (0, -0.45, -7.61))
    return g


def g_at(g, M):
    k = Group()
    g.add(k, M=M)
    return k


@part(res=0.8)
def _overhead(L, W):
    """Overhead panel of grey perforated sheet with a bright edge."""
    g = prism(rect(L, W, 0.004, 1), 0.012, "ru-white", c=0.002, holes=[rect(L - 0.1, W - 0.1, 0.02, 3)], hole_depth=0.004)
    return g.add(prism(rect(L - 0.09, W - 0.09), 0.001, "ru-perf", c=0, side=False), place(0, 0, 0.007))


def tank(w, h, n, seed):
    """A yellow tank showing through an open panel, straps across."""
    g = Group("tank")
    g.add(_tank(w, h))
    for y in (-h * 0.3, h * 0.3):
        g.add(ru.belt(w - 0.03, "ru-amber", 0.03), 0, y, 0.0265)
    ru.number(g, n, w * 0.3, h * 0.43, 0.026)
    g.label("ТОПЛИВО\nНЕ НАГРУЖАТЬ", -w * 0.2, h * 0.02, 0.0264, style="danger", h=0.012, w=0.17, hh=0.06)
    return g


@part
def _tank(w, h):
    g = prism(rect(w, h, 0.05, 5), 0.026, "ru-tank", c=0.012)
    return g.add(prism(rect(w * 0.5, 0.04, 0.02, 4), 0.004, "ru-tank", c=0.003, z=0.026), place(0, -h * 0.13, 0))


def walls(g):
    """Side walls three panels high; the joints between bays under a strip of cloth tape."""
    PL = [  # port, starboard: columns of a bay, from port's forward or starboard's aft edge
        (([LIN, LIN, LIN], [LIN, "door:ru-linen:УКЛАДКА 1", LIN]), ([LIN, LIN, "vent:ru-linen"], [LIN, LIN, LIN])),
        (([LIN, tank, None], [LIN, LIN, LIN]), ([LIME, LIN, LIN], [LIN, LIN, "door:ru-linen:ЗИП 4"])),
        (([LIN, LIN, "door:ru-lime:ФИЛЬТРЫ ПФ"], [LIN, LIN, LIN]), ([LIN, tank, None], [LIN, LIN, LIN])),
        (([LIN, LIN, LIN], [LIME, "vent:ru-lime", LIN]), ([LIN, "door:ru-linen:КАБЕЛИ", LIN], [LIN, LIN, LIN])),
        (([LIN, LIN, LIN], [LIN, LIN, "door:ru-linen:ОДЕЖДА"]), ([LIN, LIN, LIN], [LIME, LIN, LIN])),
        (([LIME, LIN, LIN], [LIN, tank, None]), ([LIN, LIN, "door:ru-lime:ГИГИЕНА"], [LIN, LIN, LIN])),
        (([LIN, LIN, LIN], [LIN, "door:ru-linen:ИНСТРУМЕНТ", LIN]), ([LIN, tank, None], [LIN, LIN, LIN])),
        (None, ([LIN, LIN, "vent:ru-linen"], [LIN, "door:ru-linen:ДОКУМЕНТЫ", LIN])),
    ]
    hs = ((0.5, 0.86, 0.5), (0.62, 0.62, 0.62), (0.42, 0.74, 0.7))

    def cols(c, k):
        out = []
        for j, col in enumerate(c):
            rows = [(h, w) for h, w in zip(hs[(k + j) % 3], col) if w is not None]
            out.append(((0.55, 0.45, 0.5)[(k * 2 + j) % 3], rows))
        return out
    for i in range(N):
        for s, side in enumerate("LR"):
            c = PL[i][s]
            if c:
                ru.layout(g, wall(side, bay(i)), P - 0.035, 1.88, cols(c, i + s), 100 * (s + 1) + i * 10, 7 * i + s, cell="fgb")
        # overhead and deck
        M = wall("O", bay(i))
        g.add(ru.tile(round(P, 3), 1.9, "ru-trim", 0.001, 0, 0), M=M @ place(0, 0, -0.014), res=0.2)
        for y in (-0.63, 0.63):
            g.add(_overhead(round(P - 0.04, 3), 0.62), M=M @ place(0, y, 0))
        g.add(ru.closeout(P - 0.04, 0.62, WHITE, 40 + i, i, 0.0, locks=True), M=M)
        if i != 7:
            g.add(ru.lamp(f"fgb:lamp:{i}", 0.5, 0.13, power=42), M=M @ place(0.0, 0, 0.012))
            for y in (-0.105, 0.105):
                g.add(ru.bent(0.62, 0.08), M=M @ place(0, y, 0.012))
        if i == 6:
            continue
        ru.layout(g, wall("D", bay(i)), P - 0.035, 1.88, [(1, [(0.62, PEACH), (0.64, PEACH if i % 2 else LIN), (0.62, PEACH)])] * 2, 60 + i * 6, 40 + i, cell="fgb")
    for i in range(N + 1):
        for side in "LROD":
            if side == "D" and i in (6, 7):
                continue
            g.add(joint(), M=wall(side, A + i * P + (0.012 if i == 0 else -0.012 if i == N else 0)))
        for side in "LROD":  # the frame is narrower than the gap: a sheet behind it, long enough to cross the next wall's in the corner
            g.add(ru.backing(0.12, 2.02), M=wall(side, A + i * P) @ place(0, 0, -0.0135))
    # the deck round Rassvet's port
    z = bay(6)
    for s in (-1, 1):
        g.add(ru.tile(0.06, 1.9, "ru-moss", 0.001, 0, 0), M=wall("D", z + s * P / 2) @ place(0, 0, -0.002), res=0.3)
    hole = -7.61 - z
    g.add(unique(prism(rect(P, 1.9, 0, 1), 0.001, "ru-moss", c=0, side=False, holes=[circle(0.5, 36, hole, 0)], hole_depth=0), "deck", 0.9), M=wall("D", z))
    g.add(unique(prism(rect(P + 0.06, 1.98, 0, 1), 0.001, "ru-linen-dark", c=0, side=False, holes=[circle(0.47, 36, hole, 0)], hole_depth=0), "deck", 0.2), M=wall("D", z) @ place(0, 0, -0.011))
    g.add(ru.port("port:fgb-nadir", "", 0.42, "ru-white", cloth=True), M=wall("D", -7.61))
    q = g_at(g, wall("D", -7.61))
    for s in (-1, 1):
        q.label("МИМ-1 «РАССВЕТ»", 0, s * 0.78, 0.0016, h=0.026, color=ru.PALE, rz=0 if s > 0 else 180)
        q.add(ru.bent(0.6), 0, s * 0.68, 0.001)


@part(res=0.4)
def joint():
    """The metal frame between two bays, a line of screws along it."""
    g = prism(rect(0.03, 1.9), 0.010, "ru-moss", c=0.002)
    return g


def seams(g):
    for x in (-W, W):
        for y in (-W, W):
            ru.seam(g, x, y, A, B, "ru-moss", 0.04)


def ends(g):
    # aft: Zvezda's tunnel begins here; no door on this side
    M = basis((0, 0, A), (1, 0, 0), (0, 1, 0))
    g.add(ru.round_plate(2.06, 2.06, 0.45, "ru-moss"), M=M)
    g.add(ru.rim(0.45, "", 0.05, cloth=True), M=M)
    q = g_at(g, M)
    q.label("СЛУЖЕБНЫЙ МОДУЛЬ «ЗВЕЗДА»", 0, 0.72, 0.0005, h=0.028, color=ru.PALE)
    q.add(ru.patch("ЗАРЯ", "1998", 0.055, "ru-red-cloth"), -0.62, 0.74, 0.0)
    q.add(ru.flag(0.16, 0.1), 0.64, 0.75, 0.0, rz=2)
    for s in (-1, 1):
        q.add(ru.bent(0.5), s * 0.72, -0.05, 0.0, rz=90)
    q.label("ДЕРЖАТЬ ПРОХОД СВОБОДНЫМ", 0, -0.73, 0.0005, style="caution", h=0.016, w=0.44, hh=0.05)
    # forward: the hatch, the tunnel, its flange
    M = basis((0, 0, B), (-1, 0, 0), (0, 1, 0))
    g.add(ru.round_plate(2.06, 2.06, 0.45, "ru-moss"), M=M)
    ru.hatch(g, "hatch:fgb-fwd", M, 0.45, label="Zarya forward", cloth=True, back="ФГБ — ГА-1")
    g.add(ru.throat(0.45, END - B, "ru-white"), M=M, res=0.9)
    q = g_at(g, M)
    q.label("ГА-1 → «ЮНИТИ»", 0.0, 0.72, 0.0005, h=0.028, color=ru.PALE)
    q.label("ВЫХОД", 0.0, -0.735, 0.0005, style="sign", h=0.026)
    q.add(ru.switches(0.2, 0.16, 33, "ru-blue", "СВЕТ ФГБ", 4, 2, ["fgb:light:0", "fgb:light:1"], names=["СВЕТ 1", "СВЕТ 2"]), 0.76, 0.42, 0.0)
    q.add(ru.leaf("ПОРЯДОК ЗАКРЫТИЯ ЛЮКА", 0.14, 0.19, 1, 10, 9), 0.76, 0.1, 0.001, rz=2)
    F = basis((0, 0, END), (1, 0, 0), (0, 1, 0))
    g.add(flange(), M=F)
    q = g_at(g, M)
    for a in (55, 125, 235, 305):  # what holds on inside the tunnel
        r = math.radians(a)
        q.add(ru.bent(0.36, 0.05), M=basis((math.cos(r) * 0.45, math.sin(r) * 0.45, -0.38), (0, 0, 1), Vector((0, 0, 1)).cross(Vector((math.cos(r), math.sin(r), 0)))))
    inside = lambda a, z, r=0.45: basis((math.cos(math.radians(a)) * r, math.sin(math.radians(a)) * r, z), (0, 0, 1), Vector((0, 0, 1)).cross(Vector((math.cos(math.radians(a)), math.sin(math.radians(a)), 0))))
    for z in (-0.17, -0.60):  # joints of the lining, with the band that hides them
        q.add(lathe([(0.452, z - 0.016), (0.440, z - 0.014), (0.440, z + 0.014), (0.452, z + 0.016)][::-1], "ru-ochre", 48))
    for k, a in enumerate((252, 262, 270)):  # cables going forward, from socket to socket
        q.add(ru.tile(0.05, 0.05, "alu", 0.008, 0.004, 0.002), M=inside(a, -0.08))
        q.add(ru.tile(0.05, 0.05, "alu", 0.008, 0.004, 0.002), M=inside(a, -0.72))
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        q.add(ru.wire([(c * 0.436, s * 0.436, -0.08), (c * 0.415, s * 0.415, -0.12), (c * 0.436, s * 0.436, -0.25), (c * 0.434, s * 0.434, -0.55), (c * 0.415, s * 0.415, -0.68), (c * 0.436, s * 0.436, -0.72)], 0.006, ("cable-grey", "cable-blue", "cable-black")[k], seed=k))
    q.add(ru.velour(0.13, 0.024, "webbing-black"), M=inside(261, -0.4, 0.421) @ place(0, 0, 0, rz=90))
    q.label("ОСТОРОЖНО\nКАБЕЛИ НЕ ТЯНУТЬ", 0, 0, h=0.012, style="caution", w=0.17, hh=0.05, M=inside(285, -0.38, 0.4488))
    q.label("СТЫК ГА-1", 0, 0, h=0.018, color=ru.INK, M=inside(90, -0.4, 0.4488))
    g.lamp(0.6, 0.6, M=basis((0, 0, A - 0.02), (1, 0, 0), (0, 1, 0)), power=1.5, color=(1, 0.97, 0.9))
    g.lamp(0.6, 0.6, M=basis((0, 0, END), (-1, 0, 0), (0, 1, 0)), power=1.6, color=(1, 0.98, 0.94))


@part(res=0.8)
def flange():
    """The tunnel's forward end as the adapter's side sees it: a bright ring, a rubber seal, bolts."""
    g = lathe([(0.66, -0.02), (0.66, 0.0), (0.56, 0.0), (0.555, 0.006), (0.54, 0.006), (0.535, 0.0), (0.47, 0.0), (0.45 + ru.BORE, -0.008), (0.45 + ru.BORE, -ru.LIP - 0.002)], "alu", 48)
    g.add(lathe([(0.553, 0.004), (0.5475, 0.010), (0.542, 0.004)], "rubber", 40))
    for i in range(16):
        a = i / 16 * 2 * math.pi
        g.add(prism(circle(0.012, 6), 0.008, "steel", c=0.0015), place(math.cos(a) * 0.605, math.sin(a) * 0.605, 0))
    return g


def control(g):
    """The panel by the forward hatch, port side. Its cupboard opens to 90 degrees: further, and the end wall keeps him from the door's edge."""
    M = wall("L", bay(7))
    ru.layout(g, M, P - 0.035, 1.88, [(1, [(0.5, LIN), (0.8, PEACH), (0.58, "door:ru-linen:ПЕРЕНОСНЫЕ ПРИБОРЫ:90")]), (0.55, [(0.62, LIN), (0.68, PEACH), (0.58, "vent:ru-linen")])], 170, 77, cell="fgb")
    q = g_at(g, M)
    z = 0.012
    q.add(ru.switches(0.42, 0.26, 41, "ru-blue", "ПУЛЬТ ФГБ · ПИТАНИЕ", 9, 3, ["fgb:p:0", "fgb:p:1", "fgb:p:2"], names=["ПИТАН 1", "ПИТАН 2", "ОБОГР"]), -0.36, 0.2, z)
    q.add(ru.keyfield(0.24, 0.26, 5, 5, 42, "ru-green", "СИГНАЛИЗАЦИЯ", 0.5), 0.02, 0.2, z)
    ru.shelf(q, -0.26, -0.13, 0.48, 0.28)
    q.add(gear.laptop("fgb:laptop:0", "ru-list", "РСЕ 4", "Zarya laptop"), M=place(-0.26, -0.128, 0.17, rx=-90))
    q.add(ru.monitor("ru-gas", 0.14, 0.105), 0.47, 0.2, z)
    for i, (t, a, m) in enumerate((("В", 15, "30"), ("А", -50, "60"))):
        ru.gauge(q, 0.42 + i * 0.11, 0.05, z, 0.036, t, a, m)
    q.add(connector(0.011), 0.04, 0.0, z)
    q.add(ru.wire([(-0.085, -0.115, 0.2), (-0.02, -0.1, 0.22), (0.03, -0.06, 0.16), (0.04, 0.0, 0.1), (0.04, 0.0, z + 0.028)], 0.0035, "cable-black", tag="Ш12", seed=4))
    q.add(ru.leaf("КРОССИРОВКА · СХЕМА", 0.13, 0.18, 0, 9, 2), 0.17, 0.2, z, rz=-2)
    q.add(ru.bent(1.0), -0.05, -0.32, z)
    q.add(ru.bent(0.8), 0.0, 0.44, z)


# ---------------------------------------------------------------- cargo
@part
def _can(r=0.13, h=0.36):
    """A bright metal can: bands, a lid with a clamp ring."""
    p = [(0, 0), (r * 0.94, 0), (r, 0.01), (r, h * 0.3), (r * 1.03, h * 0.31), (r * 1.03, h * 0.35), (r, h * 0.36), (r, h * 0.68), (r * 1.03, h * 0.69), (r * 1.03, h * 0.73), (r, h * 0.74), (r, h - 0.03), (r * 1.06, h - 0.027), (r * 1.06, h - 0.004), (r * 0.98, h), (r * 0.6, h + 0.012), (0, h + 0.014)]
    return lathe(p, "alu", 32)


def can(text, r=0.13, h=0.36):
    """The can lying along x on a wall."""
    g = Group("can")
    g.add(_can(r, h), M=place(-h / 2, 0, r + 0.01, ry=90))
    g.label(text, 0, 0, h=0.011, color=ru.INK, M=place(0.0, 0, r * 2 + 0.0106), style="plate")
    return g


def tie(g, M, r, seed=0, mats=("ru-amber", "webbing")):
    """Two straps round a can of radius r that lies on a wall."""
    for k, x in enumerate((-0.1, 0.1)):
        c = [(x, -math.cos(a) * (r * 1.03 + 0.005), r + 0.01 + math.sin(a) * (r * 1.03 + 0.005)) for a in np.linspace(-0.25, math.pi + 0.25, 11)]
        g.add(ru.lashing([(x, -r - 0.09, 0.006), (x, -r - 0.045, 0.02)] + c + [(x, r + 0.045, 0.02), (x, r + 0.09, 0.006)], mats[(k + seed) % 2]), M=M)


def cargo(g):
    """On every wall, never two alike side by side. (side, bay, x, y, what, …)"""
    wh, bl, tn, gr, og = "nomex", "ru-blue-cloth", "ru-tan", "nomex-green", "ru-orange"
    S = lambda size, m, seed, t, p="webbing-black": (lambda: ru.sack(size, m, seed, t, p, tied=True))
    loads = [
        ("L", 0, 0.10, 0.52, S(2, wh, 1, "СКЛАД 113\nСАЛФЕТКИ", bl)), ("L", 0, -0.38, -0.55, S(1, bl, 2, "ТМ 0026")), ("R", 0, -0.30, 0.55, S(0, wh, 1, "ШЛАНГИ", "ru-red-cloth")),
        ("L", 1, 0.32, 0.56, S(0, gr, 0, "НЕ ВСКРЫВАТЬ")), ("R", 1, 0.0, 0.6, S(2, wh, 0, "МЕШОК № 40\nОТХОДЫ", bl)), ("R", 1, 0.44, -0.5, S(1, wh, 1, "КТО · ПУСТЫЕ", "ru-red-cloth")),
        ("L", 2, -0.2, -0.6, S(2, wh, 0, "РАЦИОН № 17\n03.2027", "ru-red-cloth")), ("L", 2, 0.42, 0.55, S(3, og, 1, "АПТЕЧКА 2")), ("R", 2, 0.42, 0.55, S(0, bl, 0, "БЕЛЬЁ")),
        ("L", 3, 0.22, -0.58, S(2, tn, 1, "ИНСТРУМЕНТ")), ("R", 3, 0.3, 0.52, S(1, wh, 0, "КНИГИ · КИНО", bl)), ("R", 3, -0.4, -0.6, S(0, wh, 1, "ФИЛЬТРЫ ПФ-2", bl)),
        ("L", 4, 0.3, -0.56, S(1, gr, 1, "ЗИП 9")), ("L", 4, -0.35, 0.58, S(0, wh, 0, "СКЛАД 127", bl)), ("R", 4, 0.12, -0.55, S(2, wh, 1, "РАЦИОН № 18\n05.2027", "ru-red-cloth")),
        ("L", 5, -0.40, -0.6, S(0, tn, 1, "ПОСУДА")), ("R", 5, -0.35, 0.56, S(1, og, 0, "ФОТО")), ("R", 5, 0.32, -0.62, S(3, bl, 1, "ОБУВЬ")),
        ("L", 6, 0.35, 0.56, S(2, wh, 1, "СКЛАД 131\nПОЛОТЕНЦА", bl)), ("R", 6, 0.42, 0.52, S(0, tn, 0, "УКЛАДКА 8")),
        ("R", 7, -0.35, -0.6, S(0, wh, 1, "ВОДА · ПРОБЫ", bl)), ("R", 7, 0.3, 0.55, S(3, gr, 0, "ДОКУМЕНТЫ")),
        # deck and overhead, along the walls: the middle stays free
        ("D", 0, 0.05, -0.62, S(2, wh, 1, "ОБОРУДОВАНИЕ\n№ 4021", bl)), ("D", 1, 0.3, 0.64, S(1, wh, 0, "МЕШОК № 44", "ru-red-cloth")), ("D", 2, -0.3, -0.62, S(0, bl, 1, "ТМ 0031")), ("D", 3, -0.35, 0.62, S(2, wh, 0, "СКЛАД 120\nБУМАГА", bl)),
        ("D", 4, 0.35, -0.62, S(1, tn, 0, "УКЛАДКА 14")), ("D", 5, -0.45, 0.63, S(0, gr, 1, "ОДЕЯЛА")), ("D", 7, 0.35, -0.62, S(2, wh, 0, "РАЦИОН № 21", "ru-red-cloth")),
        # the big ones, low on both walls and in the deck's corners
        ("R", 0, 0.42, -0.62, S(4, wh, 1, "СКЛАД 142\nПИТАНИЕ · КОМПЛЕКТ 6", bl)), ("L", 1, -0.32, -0.55, S(5, bl, 0, "ТМ 0058\nСНЯТОЕ", "webbing")), ("R", 1, -0.25, -0.55, S(4, tn, 0, "ТЕПЛОИЗОЛЯЦИЯ")), ("L", 2, 0.42, -0.56, S(5, wh, 1, "МЕШОК № 61\nОТХОДЫ СУХИЕ", bl)),
        ("L", 3, -0.45, -0.52, S(5, gr, 1, "СПАЛЬНЫЕ МЕШКИ")), ("R", 3, 0.2, -0.43, S(4, wh, 0, "СКЛАД 150\nГИГИЕНА", "ru-red-cloth")), ("L", 4, -0.32, -0.55, S(4, wh, 1, "МЕШОК № 63\nУПАКОВКА", bl)), ("R", 4, -0.42, -0.34, S(5, bl, 1, "ТМ 0060\nКАБЕЛИ", "webbing")),
        ("R", 5, -0.32, -0.43, S(4, wh, 1, "СКЛАД 155\nПИТАНИЕ · КОМПЛЕКТ 7", bl)), ("L", 5, 0.38, -0.52, S(5, og, 0, "АВАРИЙНЫЙ ЗАПАС")), ("L", 0, 0.42, -0.5, S(4, wh, 0, "СКЛАД 140\nСМЕННЫЕ ПАНЕЛИ", "ru-red-cloth")),
        ("R", 1, 0.45, 0.58, S(3, bl, 1, "НОСКИ")), ("L", 3, -0.28, 0.6, S(0, wh, 1, "ПОСЫЛКИ", "ru-red-cloth")), ("R", 6, 0.0, 0.62, S(3, wh, 0, "ЛАМПЫ", bl)), ("L", 6, -0.2, 0.62, S(1, tn, 0, "УКЛАДКА 5")), ("R", 0, 0.32, 0.58, S(1, bl, 1, "ТМ 0061", "webbing")),
        ("L", 2, -0.1, 0.62, S(1, wh, 0, "СКЛАД 118", bl)), ("R", 4, 0.28, 0.6, S(0, gr, 1, "КИСЛОРОДНЫЕ ШАШКИ")), ("L", 5, -0.42, 0.62, S(3, wh, 1, "ПЛЁНКА", "ru-red-cloth")), ("O", 2, 0.1, -0.68, S(1, wh, 0, "СКЛАД 160", bl)), ("O", 0, 0.2, 0.66, S(3, tn, 0, "УКЛАДКА 3")),
        ("D", 2, 0.5, -0.6, S(5, wh, 0, "МЕШОК № 65\nОБУВЬ", bl)), ("D", 3, 0.36, 0.6, S(4, bl, 0, "ТМ 0063\nНАСОСЫ", "webbing")), ("D", 5, 0.15, 0.6, S(4, wh, 0, "СКЛАД 158\nВОДА · ПАКЕТЫ", "ru-red-cloth")),
        ("O", 1, 0.25, 0.66, S(0, wh, 1, "ОТХОДЫ", bl)), ("O", 3, -0.2, 0.68, S(3, bl, 0, "КОВРИКИ")), ("O", 5, 0.2, 0.66, S(0, tn, 1, "УКЛАДКА 22")),
    ]
    for i, (side, b, x, y, make) in enumerate(loads):
        M = wall(side, bay(b)) @ place(x, y, 0.014, rz=(i * 37) % 9 - 4)
        g.add(make(), M=M)
    # water drums in pairs, metal cans, solid waste
    for k, (side, b, x, y, t) in enumerate((("D", 0, -0.35, 0.62, "ЭДВ № 1101\nТЕХНИЧЕСКАЯ ВОДА"), ("D", 1, -0.49, -0.64, "ЭДВ № 1127\nПИТЬЕВАЯ ВОДА"), ("D", 1, -0.12, -0.64, "ЭДВ № 1130\nПИТЬЕВАЯ ВОДА"), ("D", 4, -0.42, 0.63, "ЭДВ-У № 0905\nУРИНА"), ("D", 5, 0.05, -0.64, "ЭДВ № 1144\nТЕХНИЧЕСКАЯ ВОДА"))):
        M = wall(side, bay(b)) @ place(x, y, 0.012, rz=(k * 53) % 40 - 20)
        g.add(ru.tank(t, h=0.32), M=M)
        g.add(ru.lashing([(-0.24, 0, 0), (-0.18, 0, 0.12), (-0.174, 0, 0.334), (0, 0, 0.352), (0.174, 0, 0.334), (0.18, 0, 0.12), (0.24, 0, 0)], "ru-amber"), M=M)
    for k, (side, b, x, y, t) in enumerate((("L", 1, 0.45, -0.42, "КОНТЕЙНЕР 7"), ("R", 2, -0.38, -0.64, "КТО № 212"), ("L", 3, 0.42, 0.62, "КОНТЕЙНЕР 12"), ("R", 4, -0.42, 0.62, "КТО № 219"), ("O", 4, 0.3, -0.66, "КОНТЕЙНЕР 15"), ("L", 5, 0.15, 0.64, "КОНТЕЙНЕР 9"))):
        M = wall(side, bay(b)) @ place(x, y, 0.012, rz=(k * 29) % 7 - 3)
        g.add(can(t, 0.115), M=M)
        tie(g, M, 0.115, k)
    # a net over odds and ends
    M = wall("R", bay(6)) @ place(-0.35, -0.62, 0.014)
    for k, (x, y, w, h, m) in enumerate(((-0.14, 0.03, 0.16, 0.2, "print-light"), (0.03, -0.02, 0.14, 0.24, "nomex-green"), (0.17, 0.04, 0.12, 0.16, "foil"))):
        g.add(ru.tile(w, h, m, 0.07, 0.012, 0.008), M=M @ place(x, y, 0, rz=k * 5 - 4))
    g.add(net(0.5, 0.34, 0.07, 0.07, 0.0016, "webbing", 3), M=M)


def hoses(g):
    """Two air hoses along the corridor, tied up every bay."""
    u = [(-0.74, 0.62, A + 0.03), (-0.74, 0.62, A + 0.12), (-0.73, 0.65, A + 0.45), (-0.71, 0.74, A + 1.0), (-0.72, 0.79, A + 1.7)]
    z = A + 2.4
    R = rng(3)
    while z < -7.2:
        u.append((-0.76 + R.uniform(-0.02, 0.03), 0.81 + R.uniform(-0.03, 0.01), z))
        z += 0.75
    u += [(-0.73, 0.78, -6.6), (-0.73, 0.72, -6.1), (-0.74, 0.67, -5.8), (-0.74, 0.66, B - 0.12), (-0.74, 0.66, B - 0.03)]
    g.add(ru.hose(u, 0.055, "nomex", 0.04, ends=(False, False)))
    for x, y, z, s in ((-0.74, 0.62, A, 1), (-0.74, 0.66, B, -1)):  # in at one end wall and out at the other: nothing lies in a hatchway that shuts
        g.add(ru.wall_flange(0.055), M=basis((x, y, z), (s, 0, 0), (0, 1, 0)))
    for p in u[5:-6:2]:
        g.add(ru.hoop(0.055), M=Matrix.Translation(p))
        g.add(ru.belt(0.24, "ru-amber", 0.02), M=wall("O", p[2]) @ place(0, p[0], 0.012, rz=90))
    # the return: from a grille by the aft end, along the deck's starboard edge, up to a flat nozzle
    v = [(0.78, -0.62, A + 0.02), (0.78, -0.62, A + 0.12), (0.80, -0.72, A + 0.5), (0.81, -0.80, A + 1.1)]
    z = A + 1.8
    while z < -9.2:
        v.append((0.82 + R.uniform(-0.03, 0.01), -0.82 + R.uniform(-0.01, 0.03), z))
        z += 0.8
    v += [(0.82, -0.78, -8.9), (0.84, -0.6, -8.62), (0.845, -0.42, -8.56), (0.845, -0.30, -8.55)]
    g.add(ru.hose(v, 0.05, "duct-ru", 0.036, ends=(True, False)))
    g.add(nozzle(), M=basis((0.845, -0.30, -8.55), (0, 0, 1), (0, 1, 0)))


@part
def nozzle():
    """Flat grey mouth of a hose: round below, wide and thin above."""
    from kit.geo import Geo
    n = 24
    a = np.linspace(0, 2 * math.pi, n + 1)
    rows = []
    for y, w, t, q in ((0.0, 0.052, 0.052, 2.0), (0.04, 0.054, 0.054, 2.0), (0.16, 0.085, 0.032, 3.0), (0.34, 0.095, 0.026, 5.0)):
        c, s = np.cos(a), np.sin(a)
        k = (np.abs(c) ** q + np.abs(s) ** q) ** (-1 / q)
        rows.append(np.stack([c * k * w, 0 * a + y, s * k * t], 1))
    V = np.array(rows).transpose(1, 0, 2)
    N = V * [1, 0, 2.5]
    N /= np.linalg.norm(N, axis=2, keepdims=True)
    g = Geo()
    g.grid(V, N, np.stack([np.repeat(a[:, None] * 0.08, 4, 1), V[:, :, 1]], 2), "ru-trim")
    g.add(prism(rect(0.176, 0.044, 0.01, 2), 0.001, "mesh", c=0, side=False), place(0, 0.335, 0, rx=-90))
    return g


def small(g):
    """Straps, rails, boxes for fire, notes, cables."""
    for i in range(N):
        for s, side in enumerate("LR"):
            if (side, i) == ("L", 7):
                continue
            M = wall(side, bay(i))
            for y, w, m, x in ((0.30, 0.62, "webbing", -0.33), (-0.22, 0.56, "webbing", 0.36), (0.13, 0.5, "ru-amber", 0.35)):
                if (i * 3 + s + int(y * 100)) % 4:
                    g.add(ru.belt(w, m), M=M @ place(x, y, 0.016))
            x = 0.0 if i % 2 else 0.68
            g.add(ru.bent(0.62), M=M @ place(x, 0.02, 0.012, rz=90))
            g.add(ru.bent(0.52), M=M @ place(-0.34 if i % 2 else 0.2, -0.32 if s else -0.34, 0.012))
    for i in (1, 3, 5):
        g.add(ru.bent(0.6), M=wall("D", bay(i)) @ place(0, 0.3 * (-1) ** (i // 2), 0.012))
    L_ = lambda i, x, y, rz=0: wall("L", bay(i)) @ place(x, y, 0.014, rz=rz)
    R_ = lambda i, x, y, rz=0: wall("R", bay(i)) @ place(x, y, 0.014, rz=rz)
    g.add(ru.extinguisher(), M=L_(3, -0.45, 0.02))
    g.add(ru.extinguisher(), M=R_(7, 0.48, 0.0))
    for k, M in enumerate((R_(3, 0.32, 0.02), R_(5, 0.32, -0.02), L_(0, -0.1, 0.0), L_(6, 0.36, -0.02))):
        g.add(ru.mask_box(k), M=M)
    g.add(ru.unit(0.24, 0.3, 0.1, "ru-white", "КРОССИРОВОЧНОЕ ПОЛЕ", 21, 4), M=L_(4, 0.32, 0.02))
    g.add(ru.unit(0.2, 0.16, 0.09, "ru-blue", "ДАТЧИК ДЫМА ИДЭ-3", 22, 2), M=R_(1, -0.34, 0.12))
    g.add(ru.unit(0.17, 0.22, 0.08, "ru-teal", "ДОЗИМЕТР Р-16", 24, 3), M=R_(6, -0.40, 0.14))
    for k, (M, t, sh) in enumerate(((L_(2, -0.12, 0.12, 3), "ОПИСЬ СКЛАДА", 5), (R_(2, 0.36, 0.1, -2), "РАЗМЕЩЕНИЕ ГРУЗОВ", 1), (L_(5, -0.36, 0.1, 2), "ПАНЕЛИ 140–149", 7), (R_(4, 0.1, 0.12, -4), "ЗАМЕНА ФИЛЬТРА", 3), (R_(0, 0.42, 0.14, 2), "УЧЁТ ВОДЫ · ЭДВ", 0))):
        g.add(ru.leaf(t, 0.14, 0.19, k % 3, 10, sh), M=M)
    for k, M in enumerate((L_(2, 0.05, 0.14, -5), L_(2, 0.16, 0.13, 3), R_(4, -0.06, 0.12, 6))):
        g.add(ru.photo(40 + k), M=M)
    for k, (t, n, m, x, y) in enumerate((("СЕВЕР", "12", "ru-blue-cloth", 0.32, 0.16), ("ГАММА", "27", "ru-red-cloth", 0.44, 0.13), ("АЛТАЙ", "33", "nomex-green", 0.31, 0.03), ("ПАМИР", "45", "ru-blue-cloth", 0.43, 0.01))):
        g.add(ru.patch(t, n, 0.045, m), M=L_(2, x, y, k * 5 - 6))
    g.add(ru.camera(1.0), M=R_(1, 0.1, 0.08, 5))
    g.add(ru.net_pocket(0.42, 0.28, 3), M=L_(6, -0.3, 0.05))
    g.add(ru.net_pocket(0.4, 0.28, 8), M=R_(0, -0.35, 0.05))
    g.add(coil(0.1, 6, 0.0042, "cable-black", 1), M=R_(5, -0.3, 0.05) @ place(0, 0, 0.01))
    g.add(coil(0.085, 5, 0.0035, "cable-white", 2), M=L_(1, -0.38, 0.05) @ place(0, 0, 0.01))
    g.add(zipbag(0.15, 0.19, 1, "ПРОБЫ ВОЗДУХА\nАК-1М"), M=R_(4, -0.36, 0.02, 6))
    g.add(zipbag(0.13, 0.17, 4, "ЗАМКИ 8 ШТ"), M=L_(3, 0.3, 0.1, -5))
    # cables along both upper edges, into sockets at the ends
    R = rng(8)
    for k in range(3):
        y = 0.80 + 0.018 * k
        pts = [(0.925, 0.55 + 0.05 * k, A + 0.25)] + [(0.90 + R.uniform(-0.012, 0.012), y + R.uniform(-0.012, 0.008), z) for z in np.arange(A + 0.6, B - 0.5, 0.62)] + [(0.925, 0.56 + 0.05 * k, B - 0.22)]
        g.add(cable(pts, (0.0065, 0.0045, 0.0055)[k], ("cable-grey", "cable-black", "cable-white")[k], 6, ends=(True, True), tags=[f"Ш{R.randint(20, 99)}-{k}"], seed=30 + k, res=0.35, turn=12))
    for prop, side, i, x, y, how in (("torch", "R", 2, 0.05, 0.2, "velcro"), ("driver", "L", 4, 0.02, 0.1, "clip"), ("pouch", "R", 6, 0.1, 0.2, "velcro"), ("notebook", "L", 5, -0.1, 0.12, "velcro")):
        g.stow(prop, how=how, M=wall(side, bay(i)) @ place(x, y, 0.016))
        g.add(ru.velour(0.05, 0.04), M=wall(side, bay(i)) @ place(x, y, 0.012))
