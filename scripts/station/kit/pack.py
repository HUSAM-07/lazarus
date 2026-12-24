"""The module's file: a JSON head, then arrays as zigzag deltas in byte planes, the lot gzipped (as scripts/person/pack.mjs
does). src/station/kit/asset.ts reads it back. The lightmap goes beside it as a grey WebP, one layer above the other."""
import gzip
import json
import math
import struct
import numpy as np
from .scene import MATERIALS


class Pack:
    def __init__(self):
        self.toc, self.parts, self.at = {}, [], 0

    def _put(self, name, raw, **meta):
        self.toc[name] = {"at": self.at, **meta}
        self.parts.append(raw)
        self.at += len(raw)

    def ints(self, name, a, delta=True):
        """n x stride integers of 16 bits (signed ones wrap)."""
        a = np.asarray(a).astype(np.int64) & 0xFFFF
        a = a.reshape(len(a), -1)
        out = []
        for s in range(a.shape[1]):
            v = a[:, s]
            if delta:
                d = np.diff(v, prepend=0) & 0xFFFF
                d = np.where(d >= 0x8000, (0x10000 - d) * 2 - 1, d * 2) & 0xFFFF
            else:
                d = v
            out += [(d & 255).astype(np.uint8).tobytes(), (d >> 8).astype(np.uint8).tobytes()]
        self._put(name, b"".join(out), n=int(a.shape[0]), stride=int(a.shape[1]), delta=int(delta))

    def floats(self, name, a):
        a = np.asarray(a, np.float32)
        b = np.frombuffer(a.tobytes(), np.uint8).reshape(-1, 4)
        self._put(name, b.T.tobytes(), n=int(a.shape[0]), stride=int(a.size // max(len(a), 1)), f=1)

    def end(self, head):
        h = json.dumps({**head, "toc": self.toc}, separators=(",", ":"), ensure_ascii=False).encode()
        return gzip.compress(struct.pack("<I", len(h)) + h + b"".join(self.parts), 9, mtime=0)


def octa(n):
    n = n / np.maximum(np.abs(n).sum(1, keepdims=True), 1e-9)
    x, y, z = n.T
    neg = z < 0
    sx, sy = np.where(x >= 0, 1, -1), np.where(y >= 0, 1, -1)
    X, Y = np.where(neg, (1 - np.abs(y)) * sx, x), np.where(neg, (1 - np.abs(x)) * sy, y)
    return np.round(np.stack([X, Y], 1) * 2047).astype(int)


def r(a, k=5):
    return [round(float(x), k) for x in a]


def write(path, flat, head):
    k = Pack()
    parts = list({id(p): p for p, *_ in flat.inst}.values())
    index = {id(p): i for i, p in enumerate(parts)}
    used, table = [], []

    def mat(name):
        if name not in used:
            used.append(name)
        return used.index(name)

    P, N, U, C, S, T, meta, charts = [], [], [], [], [], [], [], []
    for p in parts:
        g = p.geo
        v, uv, t = g.v[0], g.uv[0], g.t[0]
        # vertices in the order the triangles use them: smaller deltas, and the graphics card's cache likes it
        order, seen = [], np.full(len(v), -1)
        flatT = t.ravel()
        _, first = np.unique(flatT, return_index=True)
        order = flatT[np.sort(first)]
        seen[order] = np.arange(len(order))
        v, uv, n, c, m = v[order], uv[order], g.n[0][order], g.c[0][order], g.m[0][order]
        t = seen[t]
        lo, hi = v.min(0), v.max(0)
        q = max(float((hi - lo).max()) / 65535, 1e-6)
        ul, uh = uv.min(0), uv.max(0)
        uq = max(float((uh - ul).max()) / 65535, 1e-7)
        P.append(np.round((v - lo) / q)), N.append(octa(n)), U.append(np.round((uv - ul) / uq)), C.append(c), S.append(m)
        top = np.maximum.accumulate(np.concatenate([[-1], t.ravel()]))[:-1] + 1
        T.append(top - t.ravel())
        # A small part has one lightmap block for all of it, laid out from the front: four numbers instead of charts.
        charts.append(np.array([[*p.front, 0, 0, 0]]) if p.charts is None else p.charts)
        meta += [*lo, q, *ul, uq, len(v), len(t), 0 if p.charts is None else g.nc, int(p.size * 1000)]
    k.ints("pos", np.concatenate(P)), k.ints("nor", np.concatenate(N)), k.ints("uv", np.concatenate(U))
    k.ints("chart", np.concatenate(C)), k.ints("slot", np.concatenate(S)), k.ints("idx", np.concatenate(T), delta=False)
    k.floats("parts", np.array(meta, np.float32).reshape(len(parts), -1)), k.floats("charts", np.concatenate(charts))
    # instances, those of one part together
    I = []
    ids = {id: i + 1 for i, (id, *_) in enumerate(flat.nodes)}
    for (p, M, mats, node), at, behind in zip(flat.inst, flat.lm, flat.behind):
        pal = [mat(mats.get(s, s)) for s in p.geo.slots]
        if pal not in table:
            table.append(pal)
        I.append((index[id(p)], table.index(pal), node or ids.get(behind, 0), int(at[0]), int(at[1]), int(bool(behind and not node)), M))
    I.sort(key=lambda x: x[0])
    k.ints("inst", [x[:6] for x in I])
    pos, quat = [], []
    for x in I:
        loc, qn, sc = x[6].decompose()
        pos.append([*loc, sc.x])
        quat.append([round(c * 32767) for c in (qn.x, qn.y, qn.z, qn.w)])
    k.floats("place", pos), k.ints("turn", quat, delta=False)
    grid = head.pop("grid")
    for name, (c0, d) in grid.pop("layers").items():
        s = float(np.percentile(c0, 99.8)) or 1.0
        grid.setdefault("scale", {})[name] = s
        k.ints("air-" + name, np.concatenate([np.round(np.sqrt(np.clip(c0 / s, 0, 1)) * 4095), np.round(d * 2047)], 1))
    q4 = lambda M: r([*M.translation, *(lambda q: (q.x, q.y, q.z, q.w))(M.to_quaternion())])
    head = {
        **head, "grid": grid, "materials": used, "palettes": table,
        "nodes": [{"id": id, "at": q4(M), "in": parent, **{a: b for a, b in meta.items() if b not in (None, "")}, **({"baked": q4(flat.baked[i + 1] @ M)} if flat.baked.get(i + 1) else {})} for i, (id, M, meta, parent) in enumerate(flat.nodes)],
        "holds": [[*r(a, 4), *r(b, 4), round(rad, 4), *r(n, 3), kind, node] for a, b, rad, n, kind, node in flat.holds],
        "stows": [{"prop": p, "how": how, "at": q4(M), "in": node} for p, how, M, node in flat.stows],
        "solids": [[*r(a, 3), *r(b, 3)] for a, b in flat.boxes],
        "labels": [{**s, "at": q4(M), "in": node, "lm": lm} for (s, M, node), lm in zip(flat.labels, flat.label_lm)],
        "screens": [{"page": pg, "w": round(w, 4), "h": round(h, 4), "at": q4(M), "in": node} for pg, w, h, M, node in flat.screens],
        "glass": [{"pts": [r(p, 4) for p in pts], "at": q4(M), "in": node} for pts, M, node in flat.panes],
        "points": [{"id": id, "kind": kind, "label": label, "at": r(at, 3)} for id, kind, label, at in flat.points],
    }
    data = k.end(head)
    with open(path, "wb") as f:
        f.write(data)
    return len(data), sum(len(p.geo.v[0]) for p in parts), sum(len(p.geo.v[0]) for p, *_ in flat.inst), sum(len(p.geo.t[0]) for p, *_ in flat.inst)
