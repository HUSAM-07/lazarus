"""Builds the things to pick up (props_tools, props_food, props_own) and packs them into public/station/props.bin: a gzipped JSON
head, then per prop its corners and triangles (src/station/props/asset.ts reads them). Blender's side of scripts/props-build.mjs;
the work folder comes last on the command line. --only a,b builds some and keeps the rest from the last run; --draft skips shade."""
import json
import os
import pickle
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import numpy as np
import bpy
import props_lib as L
from kit.pack import Pack, octa

argv = sys.argv[sys.argv.index("--") + 1:]
WORK, ONLY = argv[-1], argv[argv.index("--only") + 1].split(",") if "--only" in argv else None
L.ART.update(json.load(open(os.path.join(WORK, "art.json"))))
import props_food, props_home, props_own, props_tools

MATS = json.load(open(os.path.join(HERE, "../../src/station/props/materials.json")))
NAMES = list(MATS)
CLEAR = {k for k, m in MATS.items() if m.get("k") == "film"}
ALL = {**props_tools.PROPS, **props_food.PROPS, **props_own.PROPS, **props_home.PROPS}
cache = os.path.join(WORK, "built.pickle")
built = pickle.load(open(cache, "rb")) if ONLY and os.path.exists(cache) else {}


def right_way_out(o, p, shade):
    """The shade; a part that sees nothing of the room is tried the other way round, and stays so if it then does."""
    (ao, raw), k = shade(), p["k"]
    dark = [c for c in np.unique(k[raw < 0.12]) if (raw[k == c] < 0.12).mean() > 0.8]

    def turn(cs):
        p["n"] = np.where(np.isin(k, cs)[:, None], -p["n"], p["n"])
        f = np.isin(k[p["t"][:, 0]], cs)
        p["t"][f] = p["t"][f][:, ::-1]
    if not dark:
        return ao
    turn(dark)
    ao, raw = shade()
    wrong = [c for c in dark if raw[k == c].mean() < 0.3]
    turn(wrong)
    if len(wrong) < len(dark):
        print("[props]   turned the right way out:", o.name, sorted({o.mats[int(p["m"][k == c][0])] for c in dark if c not in wrong}))
    return shade()[0] if wrong else ao


def finish(o):
    if "--big" in argv:  # where the triangles go
        for c in sorted(o.chunks, key=lambda c: -len(c["t"]))[: 40 if "--all" in argv else 9]:
            print("[props]  ", len(c["t"]), o.mats[int(c["m"][0])], np.round(c["v"].mean(0) * 1000).astype(int).tolist())
    p = o.packed()
    miss = [m for m in o.mats if m not in MATS]
    if miss:
        raise KeyError(f"{o.name}: no such material: {miss}")
    row = np.array([NAMES.index(m) for m in o.mats])
    clear = [i for i, m in enumerate(o.mats) if m in CLEAR]
    p["m"] = p["m"].astype(int)
    t = p["t"]
    # thin slivers of nothing
    v = p["v"]
    area = np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1)
    t = p["t"] = t[area > 1e-11]
    ao = np.ones(len(v)) if "--draft" in argv else right_way_out(o, p, lambda: L.shade(p, 48, 0.045, clear))
    # one corner for all that are alike once rounded
    lo, hi = v.min(0), v.max(0)
    q = max(float((hi - lo).max()) / 65535, 1e-7)
    P = np.round((v - lo) / q).astype(np.int64)
    N = octa(p["n"])
    art = p["p"].astype(int)
    U = np.where(art[:, None] == 1, np.round(np.clip(p["u"], 0, 1) * 65535), np.round(p["u"] * 20000)).astype(np.int64)  # sheet, or 1/20 mm
    M = row[p["m"]]
    A, S = np.round(np.clip(ao, 0, 1) * 63).astype(int), np.round(np.clip(p["s"], 0, 1) * 255).astype(int)
    seed = (p["k"].astype(int) * 37) % 64
    C = np.concatenate([P, N, U & 0xFFFF, (M + 256 * S)[:, None], (A + 64 * seed + 4096 * art)[:, None]], 1)
    # see-through sides last: they are drawn over what is behind them
    film = np.isin(p["m"][t[:, 0]], clear)
    t = np.concatenate([t[~film], t[film]])
    _, first, back = np.unique(C, axis=0, return_index=True, return_inverse=True)
    T = back.reshape(-1)[t].reshape(-1, 3)
    keep = (T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])
    T, n0 = T[keep], int(keep[: (~film).sum()].sum())
    C = C[first]
    order, at = np.unique(T.ravel(), return_index=True)
    order = order[np.argsort(at)]
    re = np.full(len(C), -1)
    re[order] = np.arange(len(order))
    return {"C": C[order], "T": re[T], "solid": n0, "lo": lo, "hi": hi, "q": q}


bad = 0
for name, f in ALL.items():
    if ONLY and name not in ONLY and name in built:
        continue
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        b = built[name] = finish(f())
    except Exception:
        traceback.print_exc()
        bad += 1
        continue
    size = (b["hi"] - b["lo"]) * 1000
    print(f"[props] {name:11s} {len(b['T']):6d} triangles {len(b['C']):6d} corners  {size[0]:.0f} x {size[1]:.0f} x {size[2]:.0f} mm  {time.time() - t0:.1f} s", flush=True)
pickle.dump(built, open(cache, "wb"))
if bad:
    sys.exit(f"[props] {bad} failed")

k, head = Pack(), {}
for name in ALL:
    b = built[name]
    C, T = b["C"], b["T"]
    for tag, a in (("pos", C[:, 0:3]), ("nor", C[:, 3:5]), ("uv", C[:, 5:7]), ("mat", C[:, 7:8]), ("etc", C[:, 8:9])):
        k.ints(f"{name}.{tag}", a)
    top = np.maximum.accumulate(np.concatenate([[-1], T.ravel()]))[:-1] + 1
    k.ints(f"{name}.idx", top - T.ravel(), delta=False)
    head[name] = {"lo": [round(float(x), 6) for x in b["lo"]], "hi": [round(float(x), 6) for x in b["hi"]], "step": b["q"], "solid": b["solid"]}
data = k.end({"v": 1, "props": head})
out = os.path.join(HERE, "../../public/station/props.bin")
open(out, "wb").write(data)
print(f"[props] {len(ALL)} props, {sum(len(built[n]['T']) for n in ALL)} triangles, {len(data) / 1024:.0f} KB")
