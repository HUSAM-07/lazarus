"""Signed distance → mesh, and the small Blender chores around it."""
import time
import numpy as np
import bpy
import openvdb as vdb

T0 = time.time()


def log(*a):
    print(f"[hands {time.time() - T0:6.1f}s]", *a, flush=True)


def grid_mesh(fn, lo, hi, h, levels=4):
    """The zero surface of fn (mm) inside a box, as points (mm) and quads. Coarse first, then finer only near the surface."""
    lo, hi = np.array(lo, float), np.array(hi, float)
    top = 2 ** (levels - 1)
    n = (np.ceil((hi - lo) / (h * top)).astype(int) + 1) * top
    step = h * top
    m = n // top
    ax = [lo[i] + (np.arange(m[i]) + 0.5) * step for i in range(3)]
    D = fn(np.stack(np.meshgrid(*ax, indexing="ij"), -1)).astype(np.float32)
    for _ in range(levels - 1):
        near = np.abs(D) < step * 1.9
        D = np.repeat(np.repeat(np.repeat(D, 2, 0), 2, 1), 2, 2)
        near = np.repeat(np.repeat(np.repeat(near, 2, 0), 2, 1), 2, 2)
        step /= 2
        idx = np.argwhere(near)
        for k in range(0, len(idx), 400000):
            q = idx[k:k + 400000]
            D[q[:, 0], q[:, 1], q[:, 2]] = fn(lo + (q + 0.5) * step)
    g = vdb.FloatGrid(3.0)
    g.copyFromArray(np.clip(D, -3, 3))
    g.transform = vdb.createLinearTransform(voxelSize=h)
    pts, quads = g.convertToQuads(0.0)
    # (As openvdb gives them the quads face outwards: checked on the packed mesh, where the forearm's normals point away from its axis.)
    return pts + lo + 0.5 * h, quads.copy()


def to_object(name, V, F, scale=0.001, uv=None):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(V))
    me.vertices.foreach_set("co", (np.asarray(V, np.float32) * scale).ravel())
    k = F.shape[1]
    me.loops.add(len(F) * k)
    me.loops.foreach_set("vertex_index", F.ravel().astype(np.int32))
    me.polygons.add(len(F))
    me.polygons.foreach_set("loop_start", np.arange(len(F), dtype=np.int32) * k)
    me.polygons.foreach_set("loop_total", np.full(len(F), k, np.int32))
    me.update()
    if uv is not None:
        me.uv_layers.new(name="uv").data.foreach_set("uv", np.asarray(uv, np.float32)[F.ravel()].ravel())
    else:
        me.validate()
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def verts(ob, scale=1000.0):
    v = np.empty(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertices.foreach_get("co", v)
    return v.reshape(-1, 3).astype(np.float64) * scale


def set_verts(ob, V, scale=0.001):
    ob.data.vertices.foreach_set("co", (np.asarray(V, np.float32) * scale).ravel())
    ob.data.update()


def normals(ob):
    n = np.empty(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertices.foreach_get("normal", n)
    return n.reshape(-1, 3).astype(np.float64)


def active(ob, *also):
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        if o:
            o.select_set(False)
    for o in (ob, *also):
        o.select_set(True)
    bpy.context.view_layer.objects.active = ob


def modify(ob, kind, **kw):
    m = ob.modifiers.new(kind, kind)
    for k, v in kw.items():
        setattr(m, k, v)
    active(ob)
    bpy.ops.object.modifier_apply(modifier=m.name)


def color_attr(ob, name, C):
    """A colour for every vertex (linear, 3 or 4 wide)."""
    a = ob.data.attributes.get(name) or ob.data.attributes.new(name, "FLOAT_COLOR", "POINT")
    c = np.ones((len(ob.data.vertices), 4), np.float32)
    c[:, :C.shape[1]] = C
    a.data.foreach_set("color", c.ravel())


class Turn:
    """Bakes take turns with the station's (scripts/station/build.mjs): the same lock, held only while Cycles works."""
    def __enter__(self):
        import os, tempfile
        self.dir = os.path.join(tempfile.gettempdir(), "lazarus-blender.lock")
        pid = os.path.join(self.dir, "pid")
        said = False
        while True:
            try:
                os.mkdir(self.dir)
                open(pid, "w").write(str(os.getpid()))
                return self
            except FileExistsError:
                try:
                    os.kill(int(open(pid).read()), 0)
                except (ProcessLookupError, ValueError):
                    import shutil
                    shutil.rmtree(self.dir, ignore_errors=True)
                except (FileNotFoundError, PermissionError):
                    pass
                if not said:
                    log("waiting for another bake")
                    said = True
                time.sleep(0.5)

    def __exit__(self, *a):
        import shutil
        shutil.rmtree(self.dir, ignore_errors=True)
