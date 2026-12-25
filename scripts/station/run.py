"""Blender's side of `node scripts/station/build.mjs <cell>`: build the module, bake it, write public/station/<cell>.bin and .webp."""
import argparse
import importlib
import os
import sys
import tempfile
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from kit import light as L, wear
from kit.light import LAYERS, LUM, log
from kit.pack import write
from kit.scene import MATERIALS, ROOT, flatten

ap = argparse.ArgumentParser()
ap.add_argument("cell")
ap.add_argument("--draft", action="store_true")
ap.add_argument("--no-bake", action="store_true", help="flat light: only to look at shapes")
ap.add_argument("--size", type=int)
ap.add_argument("--samples", type=int)
ap.add_argument("--out", default=os.path.join(ROOT, "public/station"), help="another folder: to look at a build without touching the game's")
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
mod = importlib.import_module(a.cell)
size = a.size or (1024 if a.draft else getattr(mod, "SIZE", 2048))
samples = a.samples or (24 if a.draft else 256)

scene = L.setup(samples)
root = mod.build()
flat = flatten(root)
worn = getattr(mod, "WORN", False)
if worn:
    log(f"{wear.panels(flat)} panels in another white")
log(f"{a.cell}: {len(flat.inst)} parts placed, {len(flat.nodes)} that move, {len(flat.labels)} labels")
texel = L.plan(flat, size, getattr(mod, "TEXEL", 0.004) * (getattr(mod, "SIZE", 2048) / size))
V, N, UV, A, T = L.expand(flat, size)
log(f"{len(V):,} vertices, {len(T):,} triangles")
bvh = BVHTree.FromPolygons(V.tolist(), T.tolist(), all_triangles=True)

# Where every label's corners lie on the lightmap of what they are stuck to.
def lm_at(p, n):
    hit, _, i, _ = bvh.ray_cast(p + n * 0.004, -n, 0.02)
    if hit is None:
        hit, _, i, _ = bvh.find_nearest(p, 0.05)
        if hit is None:
            return None
    t = T[i]
    x, y, z = V[t[0]], V[t[1]], V[t[2]]
    e0, e1, e2 = y - x, z - x, np.array(hit) - x
    d00, d01, d11, d20, d21 = e0 @ e0, e0 @ e1, e1 @ e1, e2 @ e0, e2 @ e1
    k = d00 * d11 - d01 * d01
    if abs(k) < 1e-18:
        return UV[t[0]]
    v, w = (d11 * d20 - d01 * d21) / k, (d00 * d21 - d01 * d20) / k
    return UV[t[0]] * (1 - v - w) + UV[t[1]] * v + UV[t[2]] * w

flat.label_lm = []
for s, M, node in flat.labels:
    if flat.baked.get(node):
        M = flat.baked[node] @ M
    n = (M.to_3x3() @ Vector((0, 0, 1))).normalized()
    c = lm_at(M.translation, n)
    flat.label_lm.append([round(float(q) * size, 1) for q in (c if c is not None else (0, 0))])

# Bake.
lo, hi = np.array(mod.AIR[0], float), np.array(mod.AIR[1], float)
cell = getattr(mod, "CELL", 0.15)
n, P = L.grid_of(lo, hi, cell)
layers = [x for x in LAYERS if any(l[4] == x for l in flat.lamps)]
air = {}
# Mirrors: one small picture of the surroundings every metre and a quarter of the module's length.
k = int(np.argmax(hi - lo))
count = max(1, round((hi[k] - lo[k]) / 1.25))
probes = [[round(float((lo[j] + hi[j]) / 2 if j != k else lo[k] + (i + 0.5) * (hi[k] - lo[k]) / count), 3) for j in range(3)] for i in range(count)]
if a.no_bake:
    page = np.full((size, size), 0.7, np.float32)
    air = {x: (np.full((len(P), 3), 0.7), np.zeros((len(P), 3))) for x in layers}
else:
    mat, tex = L.bake_material()
    ob = L.mesh_object(a.cell, V, T, N, UV, {"albedo": A})
    ob.data.materials.append(mat)
    pr, side, per = L.probe_mesh(P)
    pr.data.materials.append(mat)
    # A probe inside a rack sees the backs of things.
    ok = np.ones(len(P), bool)
    for i, p in enumerate(P):
        back = 0
        for d in L.DIRS:
            hit, nn, _, _ = bvh.ray_cast(Vector(p), Vector(d), 3)
            back += hit is not None and nn.dot(Vector(d)) > 0
        ok[i] = back < 3
    log(f"{len(P)} probes, {int((~ok).sum())} of them inside things")
    alb, nor = L.guides(flat, size)
    tmp = tempfile.mkdtemp()
    for x in layers:
        lamps = L.lamps_for(flat, x)
        k = 1 if x == "lamps" else 0.5
        # Only the lamps get a lightmap. The other layers come from the air grid, times how hemmed in a surface is (lightmap / air).
        if x == "lamps":
            pr.hide_render = True
            under = L.covered(ob, tex, size) & (alb.sum(2) > 0)
            log(f"{under.sum() / max(1, (alb.sum(2) > 0).sum()) * 100:.0f} % of the texels lie under something")
            raw = L.fill(L.bake(ob, tex, size, size, samples, 8), under, alb)
            page = np.maximum(L.fill(L.denoise(raw, alb, nor, os.path.join(tmp, "lm.exr")), under, alb), 0) @ LUM
            log(f"walls baked with {len(lamps)} lamps, mean {page[page > 0].mean():.3f}")
        pr.hide_render = False
        q = L.bake(pr, tex, side, side, max(48, int(samples * k)), 0)
        air[x] = tuple(L.spread(n, ok, *L.probe_fit(q, len(P), per)))
        log(f"{x}: {len(lamps)} lamps, mean in the air {(air[x][0] @ LUM).mean():.3f}")
        for o in lamps:
            bpy.data.objects.remove(o)

if worn:
    page = page * wear.marks(flat, size)

out = os.path.abspath(a.out)
os.makedirs(out, exist_ok=True)
# A grey page, square-root coded so the dark corners keep their steps.
# Right beside a lamp a wall gets many times the usual light: cut there, it would show as a flat patch with a hard edge.
lit = page[page > 0]
log("light on the walls: " + ", ".join(f"{q} %: {np.percentile(lit, q):.2f}" for q in (1, 50, 95, 99, 99.7, 99.95)))
scale = float(max(np.percentile(lit, 99.95), 1e-3))
page = np.sqrt(np.clip(page / scale, 0, 1)).astype(np.float32)
# A float image: Blender saves these numbers as they are, but squares those of a byte image on the way out.
img = bpy.data.images.new("page", size, size, alpha=False, float_buffer=True, is_data=True)
img.pixels.foreach_set(np.repeat(page[:, :, None], 4, 2).ravel())
st = bpy.context.scene.render.image_settings
st.file_format, st.quality, st.color_mode = "WEBP", 95, "RGB"
bpy.context.scene.view_settings.view_transform = "Raw"
img.file_format = "WEBP"
img.filepath_raw = os.path.join(out, a.cell + ".webp")
img.save(quality=95)

head = {"v": 1, "cell": a.cell, "size": size, "texel": round(texel, 5), "layers": layers, "scale": round(scale, 5), "draft": a.draft,
        "room": [list(x) for x in getattr(mod, "ROOM", mod.AIR)], "probes": probes,
        "lamps": [[round(float(q), 4) for q in (*(M @ Vector((0, 0, 0))), *(M.to_3x3() @ Vector((w / 2, 0, 0))), *(M.to_3x3() @ Vector((0, h / 2, 0))), p, *c)] for w, h, p, c, lay, _, M in flat.lamps if lay == "lamps"],
        "grid": {"lo": lo.tolist(), "hi": hi.tolist(), "n": n.tolist(), "layers": air}}
b, uniq, full, tri = write(os.path.join(out, a.cell + ".bin"), flat, head)
w = os.path.getsize(os.path.join(out, a.cell + ".webp"))
log(f"wrote {a.cell}.bin {b / 1024:.0f} KB, {a.cell}.webp {w / 1024:.0f} KB; {uniq:,} vertices stored, {full:,} placed, {tri:,} triangles")
