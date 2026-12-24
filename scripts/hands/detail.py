"""What a sculpting brush and a paint brush would add to the hand: creases, wrinkles, lines of the palm, nails, the skin's
grain; and its colours, gloss, and how much light gets through. All as functions of where a point of the smooth hand is."""
import numpy as np
import shape as S
from shape import FINGERS, J, RADII, frame, smooth, dab, line_dist, spline

SKIN = np.array([0.56, 0.335, 0.23])  # the pilot's face (src/person/index.ts), linear light
BLOOD = SKIN * [1.04, 0.57, 0.50]


def hashn(i):
    i = (i.astype(np.int64) * 374761393) & 0xFFFFFFFF
    i = ((i ^ (i >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((i ^ (i >> 16)) & 0xFFFFFF) / float(0xFFFFFF)


def noise(P, scale, seed=0):
    """Smooth noise, -1..1, lumps `scale` mm across."""
    q = P / scale + seed * 17.13
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = hashn((i[..., 0] + dx) * 73856093 ^ (i[..., 1] + dy) * 19349663 ^ (i[..., 2] + dz) * 83492791 ^ seed * 2654435761)
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + h * w
    return out * 2 - 1


def spots(P, cell, seed, chance):
    """Round spots scattered in space: (how near the middle of one 0..1, its own random number)."""
    q = P / cell
    i = np.floor(q).astype(np.int64)
    best = np.zeros(P.shape[:-1])
    rnd = np.zeros(P.shape[:-1])
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = i + [dx, dy, dz]
                k = c[..., 0] * 73856093 ^ c[..., 1] * 19349663 ^ c[..., 2] * 83492791 ^ seed * 2654435761
                on = hashn(k + 5) < chance
                at = c + 0.15 + 0.7 * np.stack([hashn(k + 1), hashn(k + 2), hashn(k + 3)], -1)
                r = 0.12 + 0.3 * hashn(k + 4)
                v = np.where(on, np.clip(1 - np.linalg.norm(q - at, axis=-1) / r, 0, 1), 0)
                rnd = np.where(v > best, hashn(k + 6), rnd)
                best = np.maximum(best, v)
    return best, rnd


def local(P):
    """Each point in the frame of the phalanx nearest to it: finger (-1: none), phalanx, mm along, angle round (0 = the back), radius there."""
    n = len(P)
    best = np.full(n, 4.0)
    fid = np.full(n, -1)
    seg = np.zeros(n, int)
    out = {k: (np.ones(n) if k in "Lr" else np.zeros(n)) for k in ("t", "u", "w", "L", "r")}
    for fi, f in enumerate(FINGERS):
        for s in range(3):
            a, d, up, side, L = frame(f, s)
            p = P - a
            t = p @ d
            tc = np.clip(t, 0, L if s < 2 else L + 8)
            u, w = p @ up, p @ side
            r = RADII[f][s] + (RADII[f][s + 1] - RADII[f][s]) * np.clip(t / L, 0, 1)
            dist = np.sqrt((t - tc) ** 2 + u * u + w * w) - r
            # The first phalanx only counts beyond the web: nearer the wrist it is the palm.
            if s == 0:
                dist = dist + 30 * smooth(9, 3, t) if f != "thb" else dist + 30 * smooth(L * 0.55, L * 0.3, t)
            m = dist < best
            best[m], fid[m], seg[m] = dist[m], fi, s
            for k, v in (("t", t), ("u", u), ("w", w), ("L", np.full(n, L)), ("r", r)):
                out[k][m] = v[m]
    out.update(fid=fid, seg=seg, phi=np.arctan2(out["w"], out["u"]))
    return out


def nails(P):
    """Per point: signed distance to the plate's edge in its own plane (mm, inside < 0), mm along, across (-1..1), and the finger."""
    n = len(P)
    m = np.full(n, 9.0)
    l = np.zeros(n)
    wv = np.zeros(n)
    hh = np.ones(n)
    for f in FINGERS:
        a, d, up, side, L = frame(f, 2)
        r = RADII[f][3]
        c = a + d * L * 0.70 + up * r * 0.86
        W, h = r * (0.84 if f != "thb" else 0.9), L * 0.27
        p = P - c
        ll, ww, uu = p @ d, p @ side, p @ up
        ok = (np.abs(ll) < h + 6) & (np.abs(ww) < W + 5) & (uu > -r * 0.75)
        e = -S.uni(-(np.abs(ww) - W), -(np.abs(ll) - h * np.where(ll < 0, 1 - 0.2 * (ww / W) ** 2, 1.1 - 0.22 * (ww / W) ** 2)), 2.2)
        e = np.where(ok, e, 9.0)
        k = e < m
        m[k], l[k], wv[k], hh[k] = e[k], ll[k], (ww / W)[k], h
    return m, l, wv, hh


PALM_LINES = [
    ([(-63, 36), (-69, 24), (-75, 9), (-81, -5), (-89, -14)], 0.6, 0.62),
    ([(-80, -37), (-73, -22), (-65, -5), (-59, 10), (-55, 23)], 0.55, 0.6),
    ([(-80, -37), (-70, -19), (-54, -9), (-36, -5), (-17, -6), (-5, -9)], 0.6, 0.62),
    ([(-56, 2), (-40, 4), (-22, 5)], 0.22, 0.5),
    ([(-70, 30), (-76, 26), (-86, 25)], 0.2, 0.45),
    ([(4, -22), (3, -6), (4, 10), (5, 23)], 0.38, 0.55),
    ([(11, -22), (10.5, -4), (11, 12), (12, 23)], 0.3, 0.5),
    ([(-8, -18), (-10, -2), (-9, 14)], 0.2, 0.5),
]


def relief(P, N, loc=None):
    """How far each point of the smooth hand moves along its normal (mm), and the marks left for the paint."""
    loc = loc or local(P)
    fid, seg, t, L, r, phi, w = loc["fid"], loc["seg"], loc["t"], loc["L"], loc["r"], loc["phi"], loc["w"]
    fing = fid >= 0
    # The thumb's own back and front come in over 18 mm of its root (its first bone is half in the hand): a finger's
    # marks that began at the line where the hand's stop left an edge straight across the thumb's base.
    soft = fing * np.where((fid == 0) & (seg == 0), smooth(22, 40, t), 1.0)
    back = smooth(0.15, 0.7, np.cos(phi)) * soft
    front = smooth(0.0, -0.6, np.cos(phi)) * soft
    d = np.zeros(len(P))
    crease = np.zeros(len(P))
    knuckle = np.zeros(len(P))
    fidz = np.where(fing, fid, 0) * 7.3

    def wrinkles(a, w, per, sigma, seed):
        """Fine folds across `a` (mm), every `per` or so: none quite straight, none quite as long or as deep as the next."""
        # (They wander slowly: a fold is an arc, and one that jogs every millimetre reads as a scratch.)
        q = np.stack([a / (per * 3.2), w / 7.0, fidz + seed], -1)
        line = a / per + 0.42 * noise(q, 1.0, seed) + 0.07 * noise(np.stack([a / per * 0.0, w / 2.6, fidz + seed], -1), 1.0, seed + 1)
        k = np.floor(line)
        strength = np.clip(0.75 + 0.9 * noise(np.stack([k * 3.7, w / 3.5, fidz + seed], -1), 1.0, seed + 2), 0, 1.3)
        return np.exp(-(((line - k - 0.5) * per) / sigma) ** 2) * strength

    # Joints of the fingers: mm from the joint along the finger, either side of it.
    for s in (1, 2):
        a = np.where(seg == s, t, np.where(seg == s - 1, t - L, 99.0))
        a = np.where(fing, a, 99.0)
        thumb = fid == 0
        half = np.where(s == 1, np.where(thumb, 6.0, 6.8), 4.2)
        bell = np.exp(-(a / half) ** 2) * np.exp(-(w / (r * 0.85)) ** 2)
        knuckle = np.maximum(knuckle, np.exp(-(a / half) ** 2) * back)
        # The back: an oval of loose skin in folds that the bent finger takes up. They bow round the joint.
        bow = a - (1.3 if s == 1 else 0.7) * (w / r) ** 2 * np.sign(a)
        # Three or four creases, unevenly spaced and of uneven depth (not a row of ripples: that reads as a fingerprint),
        # and between them only a faint grain of finer folds.
        wr = wrinkles(bow + 0.6 * noise(np.stack([w / 5.0, fidz + 7.0 * s, fidz * 0], -1), 1.0, 50 + s), w, 3.3 if s == 1 else 2.5, 0.34, 10 + s)
        deep = 0.3 if s == 1 else 0.19
        d -= deep * wr * bell * back
        d -= 0.035 * wrinkles(bow, w, 1.1, 0.2, 40 + s) * bell * back
        crease = np.maximum(crease, wr * bell * back * 0.5)
        # The palm's side: one or two folds right across, cut in.
        for a0, dep in (((-1.0, 0.5), (1.0, 0.38)) if s == 1 else ((-0.4, 0.42),)):
            g = np.exp(-((a - a0 - 0.3 * noise(np.stack([w / 4.0, fidz + a0, fidz * 0 + s], -1), 1.0, 31)) / 0.27) ** 2) * front * smooth(1.15, 0.7, np.abs(w) / r)
            d -= dep * g
            crease = np.maximum(crease, g)
    # Where finger meets palm: a double fold at the web's height.
    for a0, dep in ((19.0, 0.45), (21.6, 0.3)):
        g = np.exp(-((t - a0 - 0.5 * noise(np.stack([w / 4.0, fidz + a0, fidz * 0], -1), 1.0, 32)) / 0.3) ** 2) * front * (seg == 0) * (fid > 0)
        d -= dep * g
        crease = np.maximum(crease, g)
    # The thumb's root fold.
    g = np.exp(-((t - 2.0) / 0.4) ** 2) * front * (seg == 1) * (fid == 0)
    d -= 0.4 * g
    crease = np.maximum(crease, g)
    # Knuckles of the hand: looser skin, fine folds across it, fewer and fainter than on the fingers.
    for f in FINGERS[1:]:
        c = J[f][0] + [10, 1, 0]
        q = P - c
        m = np.exp(-(q[:, 1] / 7.5) ** 2 - (q[:, 2] / 6.0) ** 2) * smooth(2, 7, P[:, 0])
        wr = wrinkles(q[:, 1] - 0.05 * q[:, 2] ** 2 + 0.7 * noise(np.stack([q[:, 2] / 5.0, fidz * 0 + 3.1 * FINGERS.index(f), fidz * 0], -1), 1.0, 60), q[:, 2], 3.1, 0.34, 20 + FINGERS.index(f))
        d -= 0.17 * wr * m
        crease = np.maximum(crease, 0.3 * wr * m)
        knuckle = np.maximum(knuckle, m)
    # Lines of the palm and of the wrist.
    palm = smooth(-5, -11, P[:, 0]) * (1 - fing * (fid > 0))
    for pts, dep, wid in PALM_LINES:
        dist, at = line_dist(P[:, 1:], spline(np.array(pts, float), 6))
        g = np.exp(-(dist / wid) ** 2) * palm * smooth(0, 0.08, at) * smooth(1, 0.9, at)
        d -= dep * g
        crease = np.maximum(crease, g * min(1, dep * 2))
    # The grain: on the back two families of fine lines crossing (rhombs), finer and deeper over the knuckles.
    yz = P[:, 1:] + 0.6 * np.stack([noise(P, 5, 3), noise(P, 5, 4)], -1)
    far = np.clip(N[:, 0], 0, 1) ** 0.5
    g1 = np.abs(np.sin((yz @ [0.62, 0.78]) * 2 * np.pi / 1.25))
    g2 = np.abs(np.sin((yz @ [0.55, -0.83]) * 2 * np.pi / 1.45))
    g3 = np.abs(np.sin((yz @ [1.0, 0.1]) * 2 * np.pi / 2.3))
    grain = (1 - np.minimum(np.minimum(g1, g2), g3 + 0.2)) ** 6
    plate, nl, nw, nh = nails(P)
    onplate = smooth(0.15, -0.25, plate)
    d -= (0.05 + 0.05 * knuckle) * grain * far * (1 - onplate)
    # ---- nails: a plate let into the skin. Folds at its root and sides stand over it; its free edge stands over the fingertip.
    distal = nl > nh * 0.55
    d -= 0.3 * np.exp(-(plate / 0.3) ** 2) * (~distal)
    d += 0.2 * np.exp(-((plate - 0.75) / 0.55) ** 2) * (~distal) * smooth(nh * 0.6, -nh * 0.2, nl)
    d += 0.1 * onplate * (1 - nw ** 2) + 0.012 * onplate * np.sin(nw * 38)
    d -= 0.42 * smooth(0.0, 0.22, plate) * smooth(3.0, 0.9, plate) * distal * smooth(1.2, 0.95, np.abs(nw))
    lunula = onplate * smooth(0.0, -1.0, ((nl + nh) / (nh * 0.62)) ** 2 + (nw / 0.72) ** 2 - 1)
    free = onplate * smooth(nh * 0.84, nh * 0.95, nl + 0.9 * nw ** 2)
    marks = dict(crease=crease, knuckle=knuckle, plate=onplate, lunula=lunula, free=free, fold=np.exp(-((plate - 0.6) / 0.9) ** 2) * (~distal), under=smooth(0.0, 0.3, plate) * smooth(1.0, 0.3, plate) * distal * smooth(1.1, 0.9, np.abs(nw)),
                 palm=smooth(-3, -10, P[:, 0]) * (1 - back), back=np.maximum(back, smooth(2, 8, P[:, 0]) * (1 - soft)), fing=soft, loc=loc, grain=grain * far)
    return d, marks


def paint(P, N, disp, mk, sdf):
    """Colour (linear), gloss (roughness), how much light gets through, and how much of the sky a point sees."""
    loc = mk["loc"]
    n = len(P)
    lump = noise(P, 9, 1)
    fine = noise(P, 2.2, 2)
    palm, back = mk["palm"], mk["back"]
    tend, vein = S.back_relief(P)
    # Paler under, browner on the back and up the arm.
    c = SKIN * (1 + 0.07 * lump[:, None] * [1, 1.3, 1.5]) * (1 + 0.04 * noise(P, 28, 8)[:, None] * [0.6, 1, 1.2])
    c = c * (1 - 0.1 * back[:, None] * [0.5, 1, 1.35])
    c = c + palm[:, None] * (SKIN * [1.1, 1.06, 1.08] - SKIN) * 0.9
    # Blood: fingertips all round, knuckles, the pads of the palm in blotches, the folds at the nails.
    tips = mk["fing"] * (loc["seg"] == 2) * smooth(-2, 9, loc["t"])
    pads = palm * (0.55 * dab(P, np.array([-22, -44, -24]), np.array([14, 26, 15])) + 0.6 * dab(P, np.array([-18, -46, 25]), np.array([14, 30, 12])) + 0.55 * dab(P, np.array([-14, -84, 3]), np.array([12, 10, 34])))
    fpads = palm * mk["fing"] * np.exp(-((loc["t"] / loc["L"] - 0.5) / 0.3) ** 2) * 0.35
    red = np.clip(0.42 * tips + 0.62 * mk["knuckle"] * (0.7 + 0.3 * lump) + pads * (0.75 + 0.5 * fine) + fpads + 0.35 * mk["fold"] + 0.08 * fine + 0.06 * lump, 0, 1)
    c = c + (BLOOD - c) * (red * 0.52)[:, None]
    # Folds are darker and warmer; the grain a little.
    c = c * (1 - 0.24 * mk["crease"][:, None] * [0.9, 1, 1.04]) * (1 - 0.1 * mk["grain"][:, None])
    # Veins show blue-green through the skin; tendons do not show at rest.
    c = c * (1 - np.clip(vein * 3.0, 0, 1)[:, None] * [0.17, 0.08, 0.03])
    # Freckles and a mole or two, on the back and the arm only.
    fr, rnd = spots(P, 3.4, 7, 0.16)
    arm = np.maximum(back, smooth(-6, 2, P[:, 1]) * smooth(-6, 4, P[:, 0]))
    c = c * (1 - (smooth(0.0, 0.6, fr) * (0.14 + 0.3 * rnd) * arm * (1 - mk["plate"]))[:, None] * [0.55, 0.8, 0.95])
    mole, _ = spots(P, 26, 11, 0.02)
    c = c * (1 - (smooth(0.0, 0.5, mole) * arm * 0.6)[:, None] * [0.75, 0.9, 1.0])
    # Nails: the bed's blood under a clear plate, a pale half-moon at the root, a free edge with nothing under it.
    bed = SKIN * [1.05, 0.83, 0.78] * (1 + 0.03 * np.sin(loc["w"] * 9)[:, None])
    nail = bed + (np.array([0.62, 0.5, 0.43]) - bed) * mk["lunula"][:, None] * 0.75
    nail = nail + (np.array([0.6, 0.55, 0.46]) - nail) * mk["free"][:, None] * 0.85
    c = c + (nail - c) * mk["plate"][:, None]
    c = c * (1 - 0.3 * mk["under"][:, None])
    rough = 0.52 + 0.06 * palm - 0.06 * mk["knuckle"] + 0.12 * mk["crease"] + 0.03 * fine
    rough = rough + (0.2 + 0.05 * mk["free"] - rough) * mk["plate"]
    # Light through: how soon the far side comes, going in.
    inn = -sdf(P - N * 5.0)
    thick = np.clip(1 - inn / 5.0, 0, 1) * 0.8 + 0.2 * np.clip(1 - (-sdf(P - N * 11.0)) / 11.0, 0, 1)
    thick = np.clip(thick * (1 - 0.5 * mk["plate"]), 0, 1)
    # Sky: what stands in the way a few millimetres out, and the folds themselves.
    ao = np.clip(sdf(P + N * 4.0) / 4.0, 0, 1) * 0.6 + 0.4 * np.clip(sdf(P + N * 10.0) / 10.0, 0, 1)
    ao = np.clip(ao, 0, 1) ** 0.8 * (1 - 0.45 * np.clip(-disp / 0.5, 0, 1)) * (1 - 0.5 * mk["under"])
    return np.clip(c, 0, 1), np.clip(rough, 0.12, 0.9), thick, np.clip(ao, 0, 1)
