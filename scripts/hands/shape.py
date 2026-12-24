"""The right hand and forearm as a signed distance (mm), in the wrist bone's frame: fingers down -y, palm towards -x,
thumb towards -z, the forearm up +y. The joints are the game's (src/station/hands/model.ts, src/person/rig.ts): the mesh is
rigged to them, so nothing here may move them."""
import numpy as np

FINGERS = ("thb", "idx", "mid", "rng", "lit")
JOINTS = {
    "thb": [[-9, -22, -27], [-17, -62, -47.5], [-20.5, -93, -58], [-22, -119, -63.5]],
    "idx": [[1.5, -89, -25.5], [0.5, -132, -28.5], [-1.5, -157, -29.6], [-3.5, -180, -30]],
    "mid": [[3, -92, -3.5], [2.4, -138, -3.8], [0, -167, -3.8], [-2.5, -191, -3.6]],
    "rng": [[2, -87, 16.5], [1.4, -129.5, 19], [-1, -156.5, 20.2], [-3.5, -180, 20.8]],
    "lit": [[-0.5, -78, 34], [-1.5, -110.5, 39.5], [-3.5, -130, 42.2], [-5.5, -150, 44.4]],
}
RADII = {"thb": [13.5, 11.2, 9.9, 7.4], "idx": [10.4, 9.0, 7.9, 6.4], "mid": [10.6, 9.2, 8.1, 6.6], "rng": [10.0, 8.6, 7.6, 6.2], "lit": [8.8, 7.4, 6.6, 5.4]}
J = {f: np.array(JOINTS[f], float) for f in FINGERS}
T_BACK = np.array([0.55, 0.12, -0.83]) / np.linalg.norm([0.55, 0.12, -0.83])
BACK = {f: (T_BACK if f == "thb" else np.array([1.0, 0, 0])) for f in FINGERS}
ELBOW_Y = 262.0
TOP = 150.0  # the skin ends here, well inside the sleeve


def unit(v):
    return v / np.linalg.norm(v)


def frame(f, s):
    """A phalanx's own axes: along it, out of its back, to its side; and its length."""
    a, b = J[f][s], J[f][s + 1]
    L = np.linalg.norm(b - a)
    d = (b - a) / L
    up = unit(BACK[f] - d * (BACK[f] @ d))
    return a, d, up, np.cross(up, d), L


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def uni(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0)
    return np.minimum(a, b) - h * h / (4 * k)


def both(a, b, k):
    return -uni(-a, -b, k)


def ell(P, c, r):
    a = (P - c) / r
    k0 = np.sqrt((a * a).sum(-1))
    b = a / r
    k1 = np.sqrt((b * b).sum(-1))
    return np.where(k1 < 1e-9, -min(r), k0 * (k0 - 1) / np.maximum(k1, 1e-9))


def cone(P, a, b, ra, rb):
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = b - a
    p = P - a
    t = np.clip((p @ d) / (d @ d), 0, 1)
    return np.linalg.norm(p - t[..., None] * d, axis=-1) - (ra + (rb - ra) * t)


def dab(P, c, r):
    a = (P - c) / r
    return np.exp(-np.minimum((a * a).sum(-1), 30))


def spline(knots, per=8):
    """Points along a Catmull-Rom curve through the knots (any width)."""
    k = np.asarray(knots, float)
    out = []
    for i in range(len(k) - 1):
        p0, p1, p2, p3 = k[max(i - 1, 0)], k[i], k[i + 1], k[min(i + 2, len(k) - 1)]
        for u in np.arange(per) / per:
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3))
    out.append(k[-1])
    return np.array(out)


def tube(P, knots, per=6):
    """A round tube along a smooth curve through [x, y, z, r]."""
    pts = spline(knots, per)
    d = np.full(P.shape[:-1], 1e9)
    for a, b in zip(pts[:-1], pts[1:]):
        d = np.minimum(d, cone(P, a[:3], b[:3], a[3], b[3]))
    return d


def line_dist(P2, pts):
    """Distance in a plane to a polyline; and how far along it (0..1)."""
    d = np.full(P2.shape[:-1], 1e9)
    at = np.zeros(P2.shape[:-1])
    n = len(pts) - 1
    for i, (a, b) in enumerate(zip(pts[:-1], pts[1:])):
        e = b - a
        t = np.clip(((P2 - a) @ e) / (e @ e), 0, 1)
        q = np.linalg.norm(P2 - a - t[..., None] * e, axis=-1)
        at = np.where(q < d, (i + t) / n, at)
        d = np.minimum(d, q)
    return d, at


def finger_knots(f):
    j, r = J[f], RADII[f]
    m = lambda a, b, t: a + (b - a) * t
    return [[*j[0], r[0]], [*m(j[0], j[1], 0.5), (r[0] + r[1]) / 2 - 0.5], [*j[1], r[1]], [*m(j[1], j[2], 0.5), (r[1] + r[2]) / 2 - 0.55], [*j[2], r[2]],
            [*m(j[2], j[3], 0.55), r[2] - 0.15], [*m(j[2], j[3], 0.86), r[3]]]


def finger(P, f):
    """One finger: a waisted tube, wider than deep, its pads fuller on the palm's side, flat under the nail."""
    box = (P[..., 1] < J[f][0][1] + 30) & (np.abs(P[..., 2] - J[f][2][2]) < 46)
    d = np.full(P.shape[:-1], 60.0)
    if not box.any():
        return d
    Q = P[box]
    e = tube(Q, finger_knots(f), 5)
    for s in range(3):
        a, dr, up, side, L = frame(f, s)
        p = Q - a
        t, u, w = p @ dr, p @ up, p @ side
        r0, r1 = RADII[f][s], RADII[f][s + 1]
        rr = (r0 + r1) / 2
        inside = (t > -4) & (t < L + 10)
        if s < 2:
            # The pad of a phalanx: soft, between two creases.
            e = np.where(inside, uni(e, ell(np.stack([t, u, w], -1), np.array([L * 0.5, -rr * 0.42, 0]), np.array([L * 0.36, rr * 0.62, rr * 0.86])), 3.0), e)
            # The back is flatter than a tube between the joints.
            e += 0.45 * np.exp(-((t - L * 0.5) / (L * 0.3)) ** 2) * smooth(rr * 0.3, rr, u) * inside
            # And narrower from side to side: the shaft of the bone is slimmer than its ends.
            e += 0.55 * np.exp(-((t - L * 0.5) / (L * 0.28)) ** 2) * smooth(0.45, 0.95, np.abs(w) / rr) * inside
        else:
            # The pulp of the fingertip, and the bed of the nail: flatter, tilted down to the tip.
            e = np.where(inside, uni(e, ell(np.stack([t, u, w], -1), np.array([L * 0.52, -r1 * 0.28, 0]), np.array([L * 0.4, r1 * 0.8, r1 * 0.95])), 3.0), e)
            bed = smooth(L * 0.28, L * 0.5, t) * smooth(r1 * 0.2, r1 * 0.9, u) * np.exp(-(w / (r1 * 1.1)) ** 2)
            e += 0.5 * bed * inside
        # Joints stand out to the sides (the heads of the bones), not to the back.
        if s:
            e -= 0.7 * np.exp(-(t / 4.6) ** 2) * smooth(0.5, 1.0, np.abs(w) / r0) * (np.abs(t) < 14)
    d[box] = e
    return d


VEINS = [
    # (y, z) on the back of the hand and up the forearm; half-width, height (mm)
    ([(-80, -15), (-66, -13), (-50, -9), (-34, -8), (-14, -12), (10, -17), (45, -20), (90, -22), (150, -22)], 2.3, 0.32),
    ([(-77, 9), (-62, 7), (-48, 3), (-34, -8)], 2.0, 0.28),
    ([(-72, 26), (-56, 22), (-38, 20), (-16, 19), (12, 17), (50, 12), (100, 8), (150, 6)], 2.2, 0.3),
    ([(-48, 3), (-40, 12), (-38, 20)], 1.8, 0.22),
    ([(45, -20), (70, -8), (100, 8)], 2.0, 0.22),
]
TENDONS = [((-24, -6), (-84, -24)), ((-24, 0), (-88, -3.5)), ((-24, 6), (-83, 15.5)), ((-22, 12), (-75, 32))]


def back_relief(P):
    """Tendons and veins: how far they stand out of the back of the hand, each (mm, before any pose)."""
    yz = P[..., 1:]
    dorsal = smooth(0, 7, P[..., 0])
    tend = np.zeros(P.shape[:-1])
    for a, b in TENDONS:
        d, t = line_dist(yz, np.array([a, b], float))
        tend = np.maximum(tend, np.exp(-(d / 2.4) ** 2) * smooth(0.0, 0.25, t) * smooth(1.0, 0.8, t))
    vein = np.zeros(P.shape[:-1])
    for pts, w, h in VEINS:
        d, t = line_dist(yz, spline(np.array(pts, float), 5))
        vein = np.maximum(vein, h * np.exp(-(d / w) ** 2) * smooth(0, 0.06, t) * smooth(1, 0.94, t))
    return tend * dorsal, vein * dorsal


def hand(P, palm_only=False):
    """Distance to the skin for points P (..., 3), millimetres. `palm_only`: without thumb and fingers (what does not move)."""
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    # Forearm: an oval that widens up the arm, flat front and back.
    k = np.clip(y / 150, 0, 1.3)
    a, b = 19.5 + 9.5 * k ** 0.9, 27.0 + 10.0 * k ** 0.8
    q = np.sqrt((x / a) ** 2 + ((z - 2) / b) ** 2)
    d = both((q - 1) * a * (0.55 + 0.45 / np.maximum(q, 0.3)), -y - 30, 14)
    # A wrist is narrowest just above its bones.
    d += 1.6 * np.exp(-((y - 22) / 16) ** 2)
    d = uni(d, ell(P, np.array([1, -18, 2]), np.array([17.0, 40, 27])), 16)
    # Palm: four metacarpals fanned out, the pads of thumb and little finger, a hollow between.
    for a_, b_, ra, rb, kk in (((1, -20, -12), (2, -86, -24), 15, 11, 14), ((2, -20, -2), (3, -88, -3), 15.5, 11.2, 12), ((1.5, -20, 8), (2, -84, 15), 15, 10.6, 12), ((0, -18, 14), (-0.5, -76, 32), 14, 9.6, 12)):
        d = uni(d, cone(P, a_, b_, ra, rb), kk)
    d = uni(d, ell(P, np.array([-13, -42, -23]), np.array([12.5, 27, 16])), 12)
    d = uni(d, ell(P, np.array([-10, -44, 24]), np.array([10.5, 31, 12.5])), 12)
    d = uni(d, ell(P, np.array([-6.5, -81, 3]), np.array([8.0, 10, 31])), 13)
    d += 1.9 * dab(P, np.array([-18, -56, 3]), np.array([10, 19, 13]))
    if palm_only:
        return d
    d = uni(d, finger(P, "thb"), 8)
    # The web between thumb and index: a thin fold of skin.
    d = uni(d, cone(P, (-9, -50, -34), (-3, -66, -30), 7, 6.5), 12)
    f = np.full(d.shape, 1e9)
    for name in FINGERS[1:]:
        f = uni(f, finger(P, name), 1.0)
    d = uni(d, f, 5)
    # Fingers part where the webs end: a web reaches a third of the way to the middle joint, further on the palm's side.
    for u, v in zip(FINGERS[1:-1], FINGERS[2:]):
        a0, a1 = (J[u][0] + J[v][0]) / 2, (J[u][1] + J[v][1]) / 2
        n = unit(np.cross(a1 - a0, [1.0, 0, 0]))
        along = (P - a0) @ unit(a1 - a0)
        web = 13.5 - 5.0 * smooth(-4, 6, x)
        gap = np.abs((P - a0) @ n) - 0.75 * smooth(web, web + 5, along)
        d = np.where((along > web) & (along < 70) & (np.abs(x) < 16), np.maximum(d, -gap), d)
    # ---- the back: knuckles with valleys between, tendons, veins.
    for name in FINGERS[1:]:
        j = J[name][0]
        d -= 2.0 * dab(P, j + [9.5, 2, 0], np.array([6.5, 7.5, 6.2]))
    for u, v in zip(FINGERS[1:-1], FINGERS[2:]):
        d += 1.0 * dab(P, (J[u][0] + J[v][0]) / 2 + [9, -1, 0], np.array([6, 9, 3.2]))
    tend, vein = back_relief(P)
    d -= 0.5 * tend + vein
    # Wrist: the head of the ulna on the little finger's side, the radius' point at the thumb's, the hollow at the thumb's root.
    d -= 2.6 * dab(P, np.array([15, 13, 21]), np.array([7, 8.5, 7.5]))
    d -= 1.2 * dab(P, np.array([4, 5, -27]), np.array([7, 9, 6]))
    d += 1.3 * dab(P, np.array([8, -14, -27]), np.array([6, 9, 5]))
    d -= 1.4 * dab(P, np.array([-15, -12, 21]), np.array([6, 7, 6]))
    # The two cords of the wrist on the palm's side, and the hollow between them.
    palm = smooth(-6, -14, x)
    for zc, h in ((-7.5, 0.4), (1.5, 0.32)):
        d -= h * np.exp(-((z - zc) / 3.2) ** 2) * smooth(-4, 8, y) * smooth(95, 40, y) * palm
    # Muscle: the forearm is fuller on the thumb's side towards the elbow.
    d -= 2.0 * dab(P, np.array([6, 130, -22]), np.array([22, 60, 16]))
    return np.maximum(d, y - TOP)
