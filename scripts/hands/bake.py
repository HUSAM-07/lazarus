"""The fine hand onto a light one: fewer triangles, a layout on the page, and Cycles carries normals and paint across."""
import bmesh
import bpy
import numpy as np
import mesh as M
from mesh import log


def lowpoly(src, tris, keep=None):
    """A copy of `src` with about this many triangles. `keep` (per point, 0..1): where to spend more of them."""
    ob = src.copy()
    ob.data = src.data.copy()
    ob.name = src.name + "-low"
    bpy.context.scene.collection.objects.link(ob)
    kw = {}
    if keep is not None:
        g = ob.vertex_groups.new(name="keep")
        for lvl in range(1, 11):
            idx = np.nonzero((keep > (lvl - 1) / 10) & (keep <= lvl / 10 + (lvl == 10)))[0]
            if len(idx):
                g.add(idx.tolist(), lvl / 10, "REPLACE")
        kw = dict(vertex_group="keep", vertex_group_factor=4.0, invert_vertex_group=True)
    M.modify(ob, "DECIMATE", ratio=tris / (2 * len(ob.data.polygons)), **kw)
    M.modify(ob, "TRIANGULATE")
    ob.data.polygons.foreach_set("use_smooth", np.ones(len(ob.data.polygons), bool))
    return ob


def unwrap(ob, chart_of, cut_of=None, margin=0.004):
    """Lay the mesh out: faces with the same chart number stay together; `cut_of(a, b)` may cut a chart open along more edges."""
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    cent = np.array([f.calc_center_median() for f in bm.faces]) * 1000
    nor = np.array([f.normal for f in bm.faces])
    chart = chart_of(cent, nor)
    extra = cut_of and cut_of(cent)
    # Tidy the borders: a face goes with most of its neighbours.
    for _ in range(4):
        for f in bm.faces:
            votes = [chart[l.link_loop_radial_next.face.index] for l in f.loops]
            c = max(set(votes), key=votes.count)
            if votes.count(c) >= 2 and c != chart[f.index]:
                chart[f.index] = c
    cuts = 0
    for e in bm.edges:
        fs = e.link_faces
        e.seam = bool(len(fs) != 2 or chart[fs[0].index] != chart[fs[1].index] or (cut_of and extra(fs[0].index, fs[1].index, chart[fs[0].index])))
        cuts += e.seam
    bm.to_mesh(me)
    bm.free()
    M.active(ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=margin)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    log(f"{ob.name}: {len(me.polygons):,} triangles, {cuts} seam edges, {len(set(chart.tolist()))} charts")
    return chart


def image(name, size):
    w, h = size if isinstance(size, tuple) else (size, size)
    return bpy.data.images.new(name, w, h, alpha=False, float_buffer=True, is_data=True)


def bake_setup(low, size):
    """The light mesh's material: one picture node that bakes go into."""
    m = bpy.data.materials.new("bake-to")
    m.use_nodes = True
    node = m.node_tree.nodes.new("ShaderNodeTexImage")
    m.node_tree.nodes.active = node
    low.data.materials.clear()
    low.data.materials.append(m)
    return node


def emit_material(attr):
    m = bpy.data.materials.new("emit-" + attr)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    a = nt.nodes.new("ShaderNodeAttribute")
    a.attribute_name = attr
    e = nt.nodes.new("ShaderNodeEmission")
    o = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(a.outputs["Color"], e.inputs["Color"])
    nt.links.new(e.outputs["Emission"], o.inputs["Surface"])
    return m


def bake(low, high, node, kind, size, attr=None, reach=0.0016, margin=12, cage=None):
    """One bake from `high` onto `low`: "NORMAL" (tangent space) or "EMIT" of a colour attribute. Returns (size, size, 3)."""
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples = 1 if kind == "NORMAL" else 2
    s.cycles.use_denoising = False
    im = image(f"{kind}-{attr}", size)
    node.image = im
    if kind == "EMIT":
        high.data.materials.clear()
        high.data.materials.append(emit_material(attr))
    elif not high.data.materials:
        high.data.materials.append(bpy.data.materials.new("plain"))
    s.render.bake.use_selected_to_active = True
    s.render.bake.cage_extrusion = cage or reach * 0.5
    s.render.bake.max_ray_distance = reach
    s.render.bake.margin = margin
    s.render.bake.margin_type = "EXTEND"
    s.render.bake.use_clear = True
    if kind == "NORMAL":
        s.render.bake.normal_space = "TANGENT"
    M.active(low, high)
    bpy.ops.object.bake(type=kind)
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    return px.reshape(h, w, 4)[:, :, :3]


def save(path, rgb, quality=90):
    """Numbers 0..1 as they are into a WebP (a float picture: Blender squares the numbers of a byte one on the way out)."""
    h, w = rgb.shape[:2]
    im = bpy.data.images.new("out", w, h, alpha=False, float_buffer=True, is_data=True)
    px = np.ones((h, w, 4), np.float32)
    px[:, :, :3] = np.clip(rgb, 0, 1)
    im.pixels.foreach_set(px.ravel())
    st = bpy.context.scene.render.image_settings
    st.file_format, st.quality, st.color_mode = "WEBP", quality, "RGB"
    bpy.context.scene.view_settings.view_transform = "Raw"
    im.file_format = "WEBP"
    im.filepath_raw = path
    im.save(quality=quality)
    bpy.data.images.remove(im)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def geometry(ob):
    """The light mesh as arrays, one entry per corner that differs: position (mm), normal, tangent (xyz, sign), uv, and the triangles."""
    me = ob.data
    me.calc_tangents()
    n = len(me.loops)
    vi = np.empty(n, np.int32)
    me.loops.foreach_get("vertex_index", vi)
    co = M.verts(ob)[vi]
    get = lambda name, k: (lambda a: (me.loops.foreach_get(name, a), a.reshape(n, k))[1])(np.empty(n * k, np.float32))
    nor, tan, sign = get("normal", 3), get("tangent", 3), get("bitangent_sign", 1)
    uv = np.empty(n * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(n, 2)
    key = np.concatenate([vi[:, None], np.round(uv * 8192), np.round(nor * 64), np.round(tan * 16), sign], 1)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    me.free_tangents()
    return dict(pos=co[first], nor=nor[first], tan=np.concatenate([tan[first], sign[first]], 1), uv=uv[first], idx=inv.reshape(-1, 3).astype(np.uint32), vert=vi[first])
