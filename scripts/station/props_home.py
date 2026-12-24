"""What holds things to the walls: drawn many times over (src/station/props/index.ts). Out of the wall is +z, the wall at 0."""
from props_lib import *


def velcro():
    """A patch of loop tape, stuck on: corners cut, one of them lifting. Stretched outwards it is a block with the patch on it."""
    o = Obj("home-velcro")
    o.slab(rrect(44, 26, 3), 0.35, "paper", (0, 0, 0.18), b=0.1, seg=1)
    o.slab(rrect(42, 24, 2.5), 1.1, "velcro", (0, 0, 0.9), b=0.4)
    return o


def clip():
    """A spring clip for a bar of 30 mm along x: a riveted foot and two sprung arms with lips. Scaled to its bar."""
    o = Obj("home-clip")
    a = np.radians(np.linspace(-222, 42, 29))
    r = 15.6
    P = np.stack([0 * a, np.cos(a) * r, np.sin(a) * r + 19.5], 1)
    lip = lambda s: [(0, s * 14.2, 32.2), (0, s * 17.8, 35.4)]
    pts = np.array([lip(-1)[1], lip(-1)[0], *P[2:-2], lip(1)[0], lip(1)[1]], float)
    d = np.gradient(pts, axis=0)
    face = np.stack([0 * a[:len(pts)], d[:, 2], -d[:, 1]], 1)
    o.strap(pts, 16, face / np.linalg.norm(face, axis=1, keepdims=True), "steel", 0.9, turn=6)
    o.slab(rrect(24, 34, 3), 1.2, "steel", (0, 0, 0.6), b=0.3)
    o.slab(rrect(20, 12, 2), 2.8, "steel", (0, 0, 2.4), b=0.3)
    o.screw(3.0, (0, 12.5, 1.2)), o.screw(3.0, (0, -12.5, 1.2))
    return o


def strap():
    """An elastic band over something, 100 mm across and 50 high; stretched to what it holds, and flat when that is gone."""
    o = Obj("home-strap")
    pts = [(-62, 0, 1.2), (-53, 0, 1.4), (-49, 0, 5), (-47, 0, 38), (-40, 0, 48.5), (0, 0, 50), (40, 0, 48.5), (47, 0, 38), (49, 0, 5), (53, 0, 1.4), (62, 0, 1.2)]
    d = np.gradient(np.array(pts, float), axis=0)
    face = np.stack([-d[:, 2], 0 * d[:, 0], d[:, 0]], 1)
    o.strap(pts, 25, face / np.linalg.norm(face, axis=1, keepdims=True), "webbing-blue", 1.4, turn=8)
    for s in (-1, 1):
        o.slab(rrect(16, 29, 2), 1.4, "plastic-black", (s * 66, 0, 1.6), b=0.4)
        o.screw(3.0, (s * 68, 0, 2.3))
    return o


def loop():
    """A ring of wire on a stalk: water clings to it."""
    o = Obj("home-loop")
    a = np.linspace(0, 2 * np.pi, 41)
    o.tube(np.stack([np.cos(a) * 18, np.sin(a) * 18, 0 * a + 24], 1).tolist(), 0.8, "steel", seg=8)
    o.tube([(0, -18.4, 24), (0, -27, 20), (0, -29, 8), (0, -29, 0.5)], 1.1, "steel", seg=8)
    o.rod(8, 2.4, "plastic-black", (0, -29, 1.2))
    return o


def pad():
    """A block of note paper on a card, taped to the wall: what the pens are for. Its page has the whole of a print's place, and
    is given a picture of its own in the game (src/station/props/notes.ts)."""
    o = Obj("home-pad")
    o.slab(rrect(152, 116, 4), 1.4, "case-dark", (0, 0, 0.7), b=0.4)
    for i, (dx, dy, turn) in enumerate(((0.4, -0.3, 0.25), (-0.3, 0.2, -0.2), (0.0, 0.0, 0.0))):
        o.slab(rrect(142, 99, 0.6), 1.5, "paper", (dx, -3 + dy, 2.2 + i * 1.5), (0, 0, turn), b=0.15, seg=1)
    o.slab(rrect(143, 11, 1), 5.6, "webbing-blue", (0, 48.5, 4.0), b=0.5)
    for s in (-1, 1):
        o.slab(rrect(30, 22, 0.5), 0.3, "tape-grey", (s * 74, 52, 1.7), (0, 0, s * -38), b=0)
    o.label("photo_back", (0, -5.5, 5.95), mat="paper", scale=0.9, lift=0.1)
    return o


PROPS = {"home-pad": pad, "home-velcro": velcro, "home-clip": clip, "home-strap": strap, "home-loop": loop}
