"""What years of hands do to white panels. Nothing here costs the game anything: some panels get another row of the materials' table
(a slightly different white, more rubbed at the edges, duller), and the marks round latches and handles are taken out of the baked
light, which every pixel reads anyway. A module asks for it with WORN = True."""
import numpy as np
from mathutils import Vector
from .scene import rng

TOUCHED = ("latch_base", "handle", "paddle")  # the parts hands go to
PAINT = ("white", "white-aged", "white-worn", "white-clean", "cream")
NEAR = 0.16
HARD = 2.4  # the picture shows less than half of what the light loses: at 1 nobody could see the marks
LEAST = 0.62


def panels(flat):
    """Panels come from different batches and years: about half keep the usual white. The plates of one door go together."""
    k = 0
    for i, (p, M, mats, node) in enumerate(flat.inst):
        if p.name != "plate" or p.size < 0.15 or not any(mats.get(s, s) == "white" for s in p.geo.slots):
            continue
        c = M.translation
        R = rng(f"door {node}" if node else f"at {round(c.x / 0.06)} {round(c.y / 0.06)} {round(c.z / 0.06)}")
        to = R.choices(("white", "white-aged", "white-worn"), (35, 25, 40) if node else (50, 30, 20))[0]
        if to != "white":
            flat.inst[i] = (p, M, {**mats, **{s: to for s in p.geo.slots if mats.get(s, s) == "white"}}, node)
            k += 1
    return k


def _where(flat, M, node):
    return flat.baked[node] @ M if flat.baked.get(node) else M


def _smudges(flat):
    """Soft spots (centre, normal of what they are on, radius, how much light they take) scattered round everything that is gripped."""
    out = []
    for i, (p, M, _, node) in enumerate(flat.inst):
        if p.name not in TOUCHED:
            continue
        M, R = _where(flat, M, node), rng(1000 + i)
        lo, hi = p.geo.bounds()
        n = (M.to_3x3() @ Vector((0, 0, 1))).normalized()
        mid, half = [(lo[k] + hi[k]) / 2 for k in (0, 1)], [(hi[k] - lo[k]) / 2 for k in (0, 1)]
        out.append((M @ Vector((*mid, 0)), n, max(half) * 0.7 + 0.03, HARD * R.uniform(0.02, 0.05)))
        for _ in range(R.randint(4, 8)):
            at = Vector([mid[k] + R.uniform(-1, 1) * (half[k] + 0.03) for k in (0, 1)] + [0])
            out.append((M @ at, n, R.uniform(0.008, 0.024), HARD * R.uniform(0.03, 0.09)))
    return [np.array([list(s[k]) if k < 2 else s[k] for s in out]) for k in range(4)]


def marks(flat, size):
    """What the baked light is multiplied by, texel for texel. A flat chart lies on the page as a stretched copy of itself, so where a
    texel is in the room follows from where its corners are."""
    page = np.ones((size, size), np.float32)
    C, N, rad, amount = _smudges(flat)
    for (p, M, mats, node), at in zip(flat.inst, flat.lm):
        if p.charts is None or p.size < 0.08:
            continue
        g = p.geo
        painted = np.array([mats.get(s, s) in PAINT for s in g.slots])
        if not painted.any():
            continue
        M = _where(flat, M, node)
        R, t = np.array(M.to_3x3()), np.array(M.translation)
        near = np.linalg.norm(C - (g.v[0].mean(0) @ R.T + t), axis=1) < p.size / 2 + NEAR
        if not near.any():
            continue
        for c in np.unique(g.c[0][painted[g.m[0]]]):
            on = g.c[0] == c
            uv, v = p.lm[on], g.v[0][on] @ R.T + t
            lo, hi = np.floor(uv.min(0)).astype(int) - 1, np.ceil(uv.max(0)).astype(int) + 1
            if (hi - lo).min() < 6:
                continue
            A, *_ = np.linalg.lstsq(np.c_[uv, np.ones(len(uv))], v, rcond=None)
            if np.abs(np.c_[uv, np.ones(len(uv))] @ A - v).max() > 0.002:
                continue  # not flat
            n = np.cross(A[0], A[1])
            n /= max(np.linalg.norm(n), 1e-12)
            hits = near & (np.abs((C - v[0]) @ n) < 0.03) & (np.abs(N @ n) > 0.9)
            if not hits.any():
                continue
            lo, hi = np.maximum(lo, 0), np.minimum(hi, np.array(p.rect) * 4)
            y, x = np.mgrid[lo[1]:hi[1], lo[0]:hi[0]]
            q = np.stack([x + 0.5, y + 0.5, np.ones(x.shape)], 2) @ A
            out = np.ones(x.shape)
            for k in np.flatnonzero(hits):
                d2 = ((q - C[k]) ** 2).sum(2)
                out *= 1 - amount[k] * np.exp(-d2 / rad[k] ** 2)
            ox, oy = at[0] * 4, at[1] * 4
            page[oy + lo[1]:oy + hi[1], ox + lo[0]:ox + hi[0]] *= np.maximum(out, LEAST)
    return page
