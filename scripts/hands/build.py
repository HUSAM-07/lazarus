"""Blender's side of `node scripts/hands-build.mjs`: sculpt the hand, forearm, sleeve and watch, bake them, write public/hands.*"""
import argparse
import os
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import bpy
import shape
import mesh as M
import look
from mesh import log

ap = argparse.ArgumentParser()
ap.add_argument("--draft", action="store_true")
ap.add_argument("--look", help="write pictures of the sculpt with this path prefix, and stop")
ap.add_argument("--stage", default="all")
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
H = 0.8 if a.draft else 0.6
LO, HI = (-50, -200, -80), (38, shape.TOP + 3, 62)

import hashlib
import tempfile
CACHE = os.path.join(tempfile.gettempdir(), "lazarus-hands")
os.makedirs(CACHE, exist_ok=True)


def cached(name, files, make):
    """Keep a step's arrays until the Python that made them changes."""
    h = hashlib.sha1(("".join(open(os.path.join(HERE, f)).read() for f in files) + f"{H}{a.draft}").encode()).hexdigest()[:12]
    p = os.path.join(CACHE, f"{name}-{h}.npz")
    if os.path.exists(p):
        z = np.load(p)
        return [z[k] for k in z.files]
    out = make()
    for f in os.listdir(CACHE):
        if f.startswith(name + "-"):
            os.remove(os.path.join(CACHE, f))
    np.savez(p, *out)
    return out


V, Q = cached("base", ["shape.py", "mesh.py"], lambda: M.grid_mesh(shape.hand, LO, HI, H))
log(f"base: {len(V):,} points, {len(Q):,} quads at {H} mm")
base = M.to_object("base", V, Q)
SHOTS = [("back", (1, 0, 0), (0, 1, 0), (1, 0.6, -0.8)), ("palm", (-1, 0, 0), (0, 1, 0), (-1, 0.6, -0.6)), ("thumb", (0.25, -0.1, -1), (0, 1, 0), (0.6, 0.6, -1)), ("tips", (0.5, -1, -0.3), (1, 0, 0), (1, -0.3, -0.6))]
CLOSE = [("nails", (1, -0.5, -0.2), (0, 1, 0), (1, 0.2, -0.8)), ("knuckles", (1, -0.2, 0.3), (0, 1, 0), (1, 0.8, 0.5)), ("palm", (-1, 0.1, 0.1), (0, 1, 0), (-1, 0.7, -0.5)), ("wrist", (0.7, 0.4, 0.7), (0, 1, 0), (1, 0.2, 0.2))]
if a.look and a.stage == "shape":
    look.setup()
    base.data.materials.append(look.skin_material())
    look.shots(a.look, SHOTS)
    sys.exit(0)

# ---- the fine hand: the smooth one divided, every point moved along its normal, and painted.
import detail
if a.stage in ("all", "hand"):
    fine = M.to_object("fine", V, Q)
    M.modify(fine, "SUBSURF", levels=1 if a.draft else 2, subdivision_type="CATMULL_CLARK")
    P, N = M.verts(fine), M.normals(fine)


    def paint():
        disp, marks = detail.relief(P, N)
        return (disp, *detail.paint(P, N, disp, marks, shape.hand))


    disp, col, rough, thick, ao = cached("fine", ["shape.py", "mesh.py", "detail.py"], paint)
    M.set_verts(fine, P + N * disp[:, None])
    M.color_attr(fine, "albedo", col)
    M.color_attr(fine, "orm", np.stack([rough, thick, ao], 1))
    log(f"fine: {len(P):,} points; relief {disp.min():.2f} .. {disp.max():.2f} mm")
    if a.look:
        look.setup()
        fine.data.materials.append(look.skin_material("albedo"))
        base.hide_render = True
        look.shots(a.look, SHOTS[:2], size=(700, 900))
        look.shots(a.look + "-close", CLOSE, target=(0.004, -0.125, -0.005), dist=0.42)
        sys.exit(0)

import bake as B
import rig
import pack
import cloth
PUBLIC = os.path.join(os.path.dirname(os.path.dirname(HERE)), "public")
# Everything is written beside the cache and only moved into the game, file by file and whole, when all of it is there:
# the game never sees a half-written set.
OUT = os.path.join(CACHE, "out-draft" if a.draft else "out")
os.makedirs(OUT, exist_ok=True)
SIZE = 1024 if a.draft else 2048
look.setup(4)


def part(name, **arrays):
    """A finished part's arrays, kept so that one part can be rebuilt without the others."""
    np.savez(os.path.join(CACHE, f"part-{name}{'-draft' if a.draft else ''}.npz"), **arrays)


def want(name):
    return a.stage in ("all", name)


if want("hand"):
    # ---- the light hand, its page, and the bakes.
    bl = detail.local(V)
    _, bm = detail.relief(V, M.normals(base), bl)
    keep = np.clip(np.maximum.reduce([bm["knuckle"], bm["plate"], 0.6 * bm["crease"], 0.45 * bm["fing"], 0.42 - 0.27 * shape.smooth(60, 120, V[:, 1])]), 0, 1)
    low = B.lowpoly(base, 30000, keep)


    def chart_of(c, n):
        l = detail.local(c)
        out = np.where(n[:, 0] < 0, 0, 1)
        own = (l["fid"] > 0) & ((l["seg"] > 0) | (l["t"] > 15))
        own |= (l["fid"] == 0) & ((l["seg"] > 0) | (l["t"] > l["L"] * 0.62))
        return np.where(own, 2 + l["fid"], out)


    def cut_of(c):
        l = detail.local(c)
        side = np.array([-1, -1, 1, 1, 1])[np.maximum(l["fid"], 0)] * np.pi / 2
        s, k = np.sin(l["phi"] - side), np.cos(l["phi"] - side)
        return lambda i, j, chart: chart >= 2 and k[i] > 0 and k[j] > 0 and s[i] * s[j] < 0


    B.unwrap(low, chart_of, cut_of)
    node = B.bake_setup(low, SIZE)
    with M.Turn():
        nrm = B.bake(low, fine, node, "NORMAL", SIZE)
        alb = B.bake(low, fine, node, "EMIT", SIZE, "albedo")
        orm = B.bake(low, fine, node, "EMIT", SIZE, "orm")
    log("baked")
    B.save(os.path.join(OUT, "hands.skin.webp"), B.srgb(alb), 90)
    B.save(os.path.join(OUT, "hands.nrm.webp"), nrm, 92)
    B.save(os.path.join(OUT, "hands.orm.webp"), orm, 88)

    g = B.geometry(low)
    W = rig.weights(g["pos"], g["idx"].reshape(-1, 3))
    corr, which = rig.corrections(g["pos"], W, g["idx"].reshape(-1, 3))
    lm = detail.relief(g["pos"], g["nor"].astype(float))[1]
    me = low.data
    tri = g["idx"]
    a3 = np.linalg.norm(np.cross(g["pos"][tri[:, 1]] - g["pos"][tri[:, 0]], g["pos"][tri[:, 2]] - g["pos"][tri[:, 0]]), axis=1).sum()
    e1, e2 = g["uv"][tri[:, 1]] - g["uv"][tri[:, 0]], g["uv"][tri[:, 2]] - g["uv"][tri[:, 0]]
    a2 = np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]).sum()
    part("head", uvmm=np.array(float(np.sqrt(a3 / a2))))
    log(f"page: {a2 / 2 * 100:.0f} % used, {np.sqrt(a3 / a2) / SIZE:.3f} mm a texel")
    part("skin", pos=g["pos"] / 1000, nor=g["nor"], tan=g["tan"], uv=g["uv"], idx=g["idx"], w=W, c1=corr[:, 0] / 1000, c2=corr[:, 1] / 1000, cj=which,
         mask=np.stack([lm["palm"], lm["knuckle"], lm["plate"], lm["back"]], 1))


# ---- the sleeve.
if want("sleeve"):
    k = 2 if a.draft else 1
    cuff = cloth.IN + cloth.BAND + 6
    ss = np.concatenate([np.arange(0, cuff, 0.16 * k), np.arange(cuff, cloth.IN + cloth.Y1 - cloth.Y0 + 0.01, 0.5 * k)])
    P, F, uv, mk = cloth.grid(2048 // k, ss, True)
    hi = M.to_object("sleeve-hi", P, F)
    q = cloth.THICK * 0.8
    sl = np.concatenate([[0, 14, cloth.IN - q, cloth.IN, cloth.IN + q, cloth.IN + 8, cloth.IN + 17, cloth.IN + 26, cloth.IN + 36, cloth.IN + cloth.BAND - 2, cloth.IN + cloth.BAND + 2, cloth.IN + cloth.BAND + 7],
                         cloth.IN - cloth.Y0 + np.concatenate([np.arange(112, 222, 5.5), np.arange(222, 304, 4.0), np.arange(304, cloth.Y1 - 4, 7), [cloth.Y1]])])
    Pl, Fl, uvl, ml = cloth.grid(80, sl, False)
    lo = M.to_object("sleeve", Pl, Fl, uv=uvl)
    M.modify(lo, "TRIANGULATE")
    ao = np.where(mk["inside"], 0.45, 0.5 + 0.5 * shape.smooth(-0.5, 3.5, mk["fold"])) * (1 - 0.25 * (mk["thread"] > 0.5))
    M.color_attr(hi, "marks", np.stack([mk["thread"], mk["kind"], ao], 1))
    node = B.bake_setup(lo, SIZE)
    size = (SIZE, SIZE // 2)
    with M.Turn():
        cn = B.bake(lo, hi, node, "NORMAL", size, reach=0.007, cage=0.0035)
        cm = B.bake(lo, hi, node, "EMIT", size, "marks", reach=0.007, cage=0.0035)
    B.save(os.path.join(OUT, "hands.cloth.webp"), np.stack([cn[:, :, 0], cn[:, :, 1], cm[:, :, 2]], -1), 90)
    B.save(os.path.join(OUT, "hands.marks.webp"), np.stack([cm[:, :, 0], cm[:, :, 1], cm[:, :, 1] * 0], -1), 88)
    g = B.geometry(lo)
    # Millimetres of cloth at each point, for the weave: round the arm and along it.
    vi = g["vert"]
    mm = np.stack([ml["arc"][vi], cloth.s_of(g["uv"][:, 1])], 1)
    part("sleeve", pos=g["pos"] / 1000, nor=g["nor"], tan=g["tan"], uv=g["uv"], idx=g["idx"], w=cloth.weights(g["pos"], rig.BONES), mm=mm.astype(np.float32))
    log(f"sleeve: {len(g['pos']):,} points, {len(g['idx']):,} triangles")

# ---- the watch (no bake: flat colours on hard edges).
if want("watch"):
    import watch
    part("watch", **watch.build(lambda y: (19.5 + 9.5 * (y / 150) ** 0.9 - 1.2, 27.0 + 10.0 * (y / 150) ** 0.8 - 1.2)))

# ---- the bones' hold on the skin alone, on the hand as it was last baked (seconds: no bake).
if a.stage == "rig":
    sk = dict(np.load(os.path.join(CACHE, f"part-skin{'-draft' if a.draft else ''}.npz")))
    W = rig.weights(sk["pos"] * 1000, sk["idx"].reshape(-1, 3))
    corr, which = rig.corrections(sk["pos"] * 1000, W, sk["idx"].reshape(-1, 3))
    sk.update(w=W, c1=corr[:, 0] / 1000, c2=corr[:, 1] / 1000, cj=which)
    part("skin", **sk)
    log(f"rig: corrections up to {np.abs(corr).max():.2f} mm")

# ---- everything into one file.
z = lambda n: dict(np.load(os.path.join(CACHE, f"part-{n}{'-draft' if a.draft else ''}.npz")))
names = [n for n in ("skin", "sleeve", "watch") if os.path.exists(os.path.join(CACHE, f"part-{n}{'-draft' if a.draft else ''}.npz"))]
head = dict(v=1, bones=rig.BONES, hinges=rig.HINGES, ref=rig.REF, size=SIZE, uvmm=float(z("head")["uvmm"]), cuff=cloth.Y0 / 1000)
import watch
head["watch"] = dict(centre=[v / 1000 for v in watch.CENTRE], dial=watch.DIAL / 1000, glass=[v / 1000 for v in watch.GLASS])
n = pack.write(os.path.join(OUT, "hands.bin"), head, {n: z(n) for n in names})
import shutil
for f in sorted(os.listdir(OUT)):
    if f.startswith("hands."):
        shutil.copyfile(os.path.join(OUT, f), os.path.join(PUBLIC, f + ".new"))
        os.replace(os.path.join(PUBLIC, f + ".new"), os.path.join(PUBLIC, f))
OUT = PUBLIC
files = [f for f in sorted(os.listdir(OUT)) if f.startswith("hands.")]
total = sum(os.path.getsize(os.path.join(OUT, f)) for f in files)
log("wrote " + ", ".join(f"{f} {os.path.getsize(os.path.join(OUT, f)) / 1024:.0f} KB" for f in files) + f"; {total / 1e6:.2f} MB in all; " + ", ".join(f"{n} {len(z(n)['idx']):,} triangles" for n in names))
