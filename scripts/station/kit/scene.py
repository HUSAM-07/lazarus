"""A module as a tree of instanced parts, plus everything the game needs to know about it (handholds, controls, places for
props, labels, lamps, collision boxes). `flatten()` turns the tree into flat lists for the lightmap and the pack."""
import functools
import json
import math
import os
import random
import numpy as np
from mathutils import Matrix, Vector
from .geo import Geo, basis, place

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
with open(os.path.join(ROOT, "src/station/kit/materials.json")) as f:
    MATERIALS = json.load(f)


class Part:
    """One piece of geometry, stored once however often it is used. res: lightmap texels relative to the module's."""
    count = 0

    def __init__(self, geo, name, res=1.0):
        geo.packed()
        for s in geo.slots:
            if s not in MATERIALS:
                raise KeyError(f"{name}: no material '{s}' in materials.json")
        # A triangle always looks the way its corners' normals do, whichever way round it was written.
        t, v, n = geo.t[0], geo.v[0], geo.n[0]
        if len(t):
            back = (np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]) * n[t].sum(1)).sum(1) < 0
            geo.t[0] = np.where(back[:, None], t[:, ::-1], t)
        self.geo, self.name, self.res = geo, name, res
        self.size = float(np.linalg.norm(np.subtract(*geo.bounds()))) if geo.nv else 0.0


def part(fn=None, *, res=1.0):
    """Decorator: the function returns a Geo; the same arguments give the same Part, so it is stored and unwrapped once."""
    if fn is None:
        return lambda f: part(f, res=res)
    memo = {}

    @functools.wraps(fn)
    def make(*a, **k):
        key = json.dumps([a, sorted(k.items())], default=lambda o: np.asarray(o).round(5).tolist())
        if key not in memo:
            memo[key] = Part(fn(*a, **k), fn.__name__, res)
        return memo[key]
    return make


def unique(geo, name="unique", res=1.0):
    """A one-off (a cable, a fold of cloth)."""
    return Part(geo, name, res)


_known = {}


def _same(geo):
    """Bare geometry becomes a Part; the same shape twice is the same Part."""
    geo.packed()
    key = (geo.v[0].round(6).tobytes(), geo.m[0].tobytes(), tuple(geo.slots))
    if key not in _known:
        _known[key] = Part(geo, "geo", 0.6)
    return _known[key]


def _at_res(p, res):
    key = (id(p), res)
    if key not in _known:
        _known[key] = Part(p.geo, p.name, res)
    return _known[key]


class Group:
    """Parts with places. Everything is in the group's own frame until it is added to another one."""

    def __init__(self, name=""):
        self.name = name
        self.items = []
        self.labels, self.holds, self.stows, self.boxes, self.lamps, self.screens, self.points, self.panes = [], [], [], [], [], [], [], []
        self.nodes = []
        self.behind = None

    def add(self, child, x=0, y=0, z=0, rx=0, ry=0, rz=0, M=None, mats=None, s=1.0, res=None):
        """Put a part, a group or bare geometry in. mats: {slot material: other material} swaps paint without new geometry.
        res: lightmap detail of this one part (0.2 for the back of a rack nobody sees well)."""
        if isinstance(child, Geo):
            child = _same(child)
        if res is not None and isinstance(child, Part) and child.res != res:
            child = _at_res(child, res)
        self.items.append((child, M if M is not None else place(x, y, z, rx, ry, rz, s), mats or {}, None))
        return child

    def inside(self, door):
        """A new group for what a door or drawer hides: the bake finds it dark, the game lights it as that control opens."""
        g = Group()
        g.behind = door
        self.add(g)
        return g

    def label(self, text, x, y, z=0.0004, h=0.004, style="ink", M=None, **k):
        """Text on a surface. h: cap height (m). style: see src/station/kit/labels.ts. k: w, color, bg, align, font, lines, rz…"""
        rz = k.pop("rz", 0)
        self.labels.append(({"t": text, "h": h, "s": style, **k}, M if M is not None else place(x, y, z, rz=rz)))

    def handhold(self, a, b, r=0.016, n=(0, 0, 1), kind="rail"):
        """A segment a hand can close on: its two ends, its radius, the way its open side looks."""
        self.holds.append((Vector(a), Vector(b), r, Vector(n), kind))

    def control(self, id, kind, child, x=0, y=0, z=0, rx=0, ry=0, rz=0, M=None, axis=(0, 0, 1), range=(0, 90), detents=None, motion="turn",
                shape="pinch", at=(0, 0, 0.02), out=(0, 0, 1), along=None, radius=None, label="", value=None, spring=None, tool=None, size=None, use=None, baked=None):
        """Something fixed that moves on one axis: a ControlDef of src/station/interact.ts. The child's origin is the pivot (the
        hinge) and its pose here is value 0. motion 'turn': range, detents, value in degrees about `axis`; 'slide': metres along it.
        shape, at, out, along (GripDef.axis), radius: the grip, in the child's frame. use: what F does in the systems (an item id).
        baked: its usual place, if that isn't value 0 (a hatch that mostly stands open): the light is baked with it there."""
        self.nodes.append((id, child, M if M is not None else place(x, y, z, rx, ry, rz),
                           dict(kind=kind, axis=axis, range=range, detents=detents, motion=motion, shape=shape, grip=at, out=out, along=along,
                                radius=radius, label=label, value=value, spring=spring, tool=tool, size=size, use=use), baked))

    def stow(self, prop, x=0, y=0, z=0, rx=0, ry=0, rz=0, how="velcro", M=None):
        """Where a loose thing lives (PropDef.home). prop: the props' builder's name for it. how: velcro, clip, bag or strap."""
        self.stows.append((prop, how, M if M is not None else place(x, y, z, rx, ry, rz)))

    def solid(self, w, h, d, x=0, y=0, z=0):
        """Collision: a box w x h standing d out of the wall at (x, y, z)."""
        self.boxes.append((Vector((x - w / 2, y - h / 2, z)), Vector((x + w / 2, y + h / 2, z + d))))

    def lamp(self, w, h, x=0, y=0, z=0, power=1.0, color=(1, 1, 1), layer="lamps", M=None, spread=180):
        """Light for the bake: a rectangle w x h shining along +z. power: radiance. layer: lamps, emergency or day."""
        self.lamps.append((w, h, power, color, layer, spread, M if M is not None else place(x, y, z)))

    def screen(self, page, w, h, x=0, y=0, z=0.0005, M=None, rx=0, ry=0, rz=0):
        """A lit display. page: a name in src/station/kit/screens.ts."""
        self.screens.append((page, w, h, M if M is not None else place(x, y, z, rx, ry, rz)))

    def glass(self, outline, x=0, y=0, z=0, rx=0, ry=0, rz=0, M=None):
        """A flat window pane: its corners (x, y) in order, z towards the room. Not in the bake: light and looks pass through, so
        what is behind it must be a real opening."""
        self.panes.append(([(float(a), float(b)) for a, b in outline], M if M is not None else place(x, y, z, rx, ry, rz)))

    def point(self, id, kind, label, at):
        """An interactable of the station's systems (what F finds): where you aim."""
        self.points.append((id, kind, label, Vector(at)))


class Flat:
    def __init__(self):
        self.behind = []
        self.baked = {}
        self.inst, self.labels, self.holds, self.nodes, self.stows, self.boxes, self.lamps, self.screens, self.points, self.panes = [], [], [], [], [], [], [], [], [], []


def flatten(g, M=None, out=None, mats=None, node=0, behind=None):
    out = out or Flat()
    M = M or Matrix.Identity(4)
    mats = mats or {}
    R = M.to_3x3()
    behind = g.behind or behind
    for child, m, mm, _ in g.items:
        sub = {**{k: mats.get(v, v) for k, v in mm.items()}, **{k: v for k, v in mats.items() if k not in mm}}
        if isinstance(child, Part):
            out.inst.append((child, M @ m, sub, node))
            out.behind.append(behind)
        else:
            flatten(child, M @ m, out, sub, node, behind)
    for spec, m in g.labels:
        out.labels.append((spec, M @ m, node))
    for a, b, r, n, kind in g.holds:
        out.holds.append((M @ a, M @ b, r, (R @ n).normalized(), kind, node))
    for prop, how, m in g.stows:
        out.stows.append((prop, how, M @ m, node))
    for a, b in g.boxes:
        c = [M @ Vector((x, y, z)) for x in (a.x, b.x) for y in (a.y, b.y) for z in (a.z, b.z)]
        out.boxes.append(([min(p[k] for p in c) for k in range(3)], [max(p[k] for p in c) for k in range(3)]))
    for w, h, p, col, layer, spread, m in g.lamps:
        out.lamps.append((w, h, p, col, layer, spread, M @ m))
    for page, w, h, m in g.screens:
        out.screens.append((page, w, h, M @ m, node))
    for pts, m in g.panes:
        out.panes.append((pts, M @ m, node))
    for id, kind, label, at in g.points:
        out.points.append((id, kind, label, M @ at))
    for id, child, m, meta, baked in g.nodes:
        k = len(out.nodes) + 1
        out.nodes.append((id, M @ m, meta, node))
        # from rest to where it is baked, for it and all that rides on it
        out.baked[k] = M @ baked @ (M @ m).inverted() if baked is not None else out.baked.get(node)
        w = Group()
        w.add(child, M=Matrix.Identity(4))
        flatten(w, M @ m, out, mats, k, behind)
    return out


def rng(seed):
    return random.Random(seed)
