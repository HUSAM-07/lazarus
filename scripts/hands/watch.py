"""A wrist watch of no make: a steel three-hander on a cloth strap, built straight as a light mesh (hard edges, flat colours),
in the wrist's frame (mm) on the back of the forearm. The game mirrors it to the left arm and adds the glass and the hands."""
import numpy as np

Y, Z = 31.0, 2.0          # the middle of the watch along the arm, and the arm's middle line
BACK = 21.4               # the case's back, mm out of the arm's middle (the skin is just under it)
CENTRE = (BACK, Y, Z)
DIAL = 8.2                # the dial above the case's back
GLASS = (9.8, 16.0)       # the glass: its height above the back, its radius
STEEL, BLACK, DIALC, LUME, STRAP, RING = (0.6, 0.6, 0.58), (0.02, 0.02, 0.022), (0.011, 0.016, 0.03), (0.72, 0.76, 0.6), (0.05, 0.055, 0.045), (0.2, 0.21, 0.22)


class Soup:
    def __init__(self):
        self.p, self.n, self.c, self.r, self.t = [], [], [], [], []

    def quad(self, a, b, c, d, col, rough, metal, normals=None):
        """Corners in order, seen from outside anticlockwise."""
        a, b, c, d = (np.asarray(v, float) for v in (a, b, c, d))
        n = np.cross(b - a, d - a)
        n = n / (np.linalg.norm(n) or 1)
        k = len(self.p)
        self.p += [a, b, c, d]
        self.n += list(normals) if normals is not None else [n] * 4
        self.c += [col] * 4
        self.r += [(rough, metal)] * 4
        self.t += [(k, k + 1, k + 2), (k, k + 2, k + 3)]

    def box(self, c, ax, ay, az, col, rough, metal):
        """A box from its middle and three half-edges (vectors)."""
        c, ax, ay, az = (np.asarray(v, float) for v in (c, ax, ay, az))
        for u, v, w in ((ax, ay, az), (ay, az, ax), (az, ax, ay)):
            for s in (1, -1):
                o = c + w * s
                q = [o - u - v, o + u - v, o + u + v, o - u + v]
                self.quad(*(q if s > 0 else q[::-1]), col, rough, metal)

    def lathe(self, prof, cols, n=44, c=CENTRE, rough=0.3, metal=1.0, pars=None):
        """Turned about +x through c: prof is (radius, height above the back) from the middle of the back round to the middle of the top."""
        c = np.asarray(c, float)
        for i, ((r0, h0), (r1, h1)) in enumerate(zip(prof[:-1], prof[1:])):
            d = np.array([r1 - r0, h1 - h0])
            nn = np.array([d[1], -d[0]]) / (np.linalg.norm(d) or 1)  # (radial, axial) of the face's normal
            ro, me = pars[i] if pars else (rough, metal)
            for k in range(n):
                a0, a1 = 2 * np.pi * k / n, 2 * np.pi * (k + 1) / n
                e = lambda a: np.array([0, np.cos(a), np.sin(a)])
                pt = lambda r, h, a: c + [h, 0, 0] + e(a) * r
                nm = lambda a: e(a) * nn[0] + np.array([nn[1], 0, 0])
                q = [pt(r0, h0, a0), pt(r1, h1, a0), pt(r1, h1, a1), pt(r0, h0, a1)]
                ns = [nm(a0), nm(a0), nm(a1), nm(a1)]
                if np.dot(np.cross(q[1] - q[0], q[3] - q[0]), ns[0]) < 0:
                    q, ns = q[::-1], ns[::-1]
                self.quad(*q, cols[i], ro, me, ns)

    def arrays(self):
        return dict(pos=np.array(self.p) / 1000, nor=np.array(self.n), idx=np.array(self.t, np.uint32), col=np.sqrt(np.array(self.c)), par=np.array(self.r))


def build(skin_radii):
    """`skin_radii(y)` → the arm's half-axes (front-back, side-side) there, for the strap to lie on."""
    s = Soup()
    # Case, bezel with a black insert, the slope under the glass, the dial.
    prof = [(0, 0), (17.4, 0), (19.0, 0.9), (19.6, 2.4), (19.6, 6.3), (19.0, 7.4), (19.9, 7.4), (19.9, 8.7), (18.7, 10.2), (16.3, 10.45), (16.0, 10.0), (16.0, 9.6), (14.9, DIAL), (0, DIAL)]
    cols = [STEEL] * 8 + [BLACK, STEEL, STEEL, RING, DIALC]
    pars = [(0.34, 1)] * 8 + [(0.32, 0), (0.25, 1), (0.25, 1), (0.5, 0), (0.48, 0)]
    s.lathe(prof, cols, pars=pars)
    x = BACK + DIAL
    # Hour marks: bars, longer at the quarters, a pair at twelve (towards +z: the far side as the wearer reads it).
    for h in range(12):
        a = 2 * np.pi * h / 12
        rad, tan = np.array([0, -np.sin(a), np.cos(a)]), np.array([0, np.cos(a), np.sin(a)])
        r0, r1 = (9.2 if h % 3 == 0 else 10.8), 13.7
        for off in ((-1.05, 1.05) if h == 0 else (0,)):
            s.box(np.array([x + 0.15, Y, Z]) + rad * (r0 + r1) / 2 + tan * off, [0.15, 0, 0], rad * (r1 - r0) / 2, tan * (0.62 if h else 0.7), LUME, 0.55, 0)
    # The post the hands turn on.
    s.lathe([(0.9, DIAL), (0.9, DIAL + 1.25), (0, DIAL + 1.25)], [STEEL, STEEL], n=10, pars=[(0.3, 1)] * 2)
    # Crown, on the hand's side, and the lugs.
    cc = np.array([BACK + 4.3, Y - 19.6, Z])
    for k in range(12):
        a0, a1 = 2 * np.pi * k / 12, 2 * np.pi * (k + 1) / 12
        e = lambda a: np.array([np.cos(a), 0, np.sin(a)]) * 2.6
        s.quad(cc + e(a0), cc + e(a0) - [0, 3.4, 0], cc + e(a1) - [0, 3.4, 0], cc + e(a1), STEEL, 0.45, 1)
        s.quad(cc - [0, 3.4, 0], cc + e(a1) - [0, 3.4, 0], cc + e(a0) - [0, 3.4, 0], cc - [0, 3.4, 0], STEEL, 0.3, 1)
    for sy in (-1, 1):
        for sz in (-1, 1):
            s.box([BACK + 2.6, Y + sy * 11.6, Z + sz * 21.2], [2.4, 0, 0], [0, 1.5, 0], [-1.6, 0, 3.6], STEEL, 0.34, 1)
    # The strap: a band of cloth round the arm, under the case; a keeper and a buckle on the palm's side.
    a_, b_ = skin_radii(Y)
    n, t, half = 56, 1.5, 10.5
    ring = lambda th, off: np.array([(a_ + off) * np.cos(th), 0, Z + (b_ + off) * np.sin(th)])
    for k in range(n):
        t0, t1 = 2 * np.pi * k / n, 2 * np.pi * (k + 1) / n
        for y0, y1, o0, o1 in ((-half, half, 0.6 + t, 0.6 + t), (half, half, 0.6 + t, 0.4), (-half, -half, 0.4, 0.6 + t)):
            q = [ring(t0, o0) + [0, Y + y0, 0], ring(t1, o0) + [0, Y + y0, 0], ring(t1, o1) + [0, Y + y1, 0], ring(t0, o1) + [0, Y + y1, 0]]
            nm = np.cross(q[1] - q[0], q[3] - q[0])
            out = ring((t0 + t1) / 2, 5) - ring((t0 + t1) / 2, 0) if o0 == o1 else np.array([0, y0, 0])
            s.quad(*(q if nm @ out > 0 else q[::-1]), STRAP, 0.9, 0)
    for th, w, col, ro, me, hh in ((np.pi - 0.42, 2.6, STRAP, 0.9, 0, 12.0), (np.pi + 0.3, 1.3, STEEL, 0.3, 1, 13.0)):
        o = ring(th, 0.6 + t + 0.9)
        tang = ring(th + 0.01, 0) - ring(th - 0.01, 0)
        tang /= np.linalg.norm(tang)
        s.box(o + [0, Y, 0], np.cross(tang, [0, 1, 0]) * 0.9, [0, hh, 0], tang * w, col, ro, me)
    return s.arrays()
