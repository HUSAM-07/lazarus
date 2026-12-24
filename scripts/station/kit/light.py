"""Light: every part gets its place on the module's lightmap, Cycles bakes one layer per set of lamps, and a grid of small
probes measures the light in the free air (for hands, props and controls, and for the direction and colour of the light)."""
import math
import time
import bpy
import numpy as np
from mathutils import Matrix
from .scene import MATERIALS

LAYERS = ("lamps", "emergency", "day")
LUM = np.array([0.2126, 0.7152, 0.0722])
T0 = time.time()


def log(*a):
    print(f"[station {time.time() - T0:6.1f}s]", *a, flush=True)


def lin(hexs):
    s = np.array([int(hexs[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)


# ------------------------------------------------------------ the lightmap's plan
def shelf(sizes, width):
    """Rectangles (blocks) onto shelves, tallest first. Returns their corners and the height used."""
    order = np.lexsort((-sizes[:, 0], -sizes[:, 1]))
    at = np.zeros((len(sizes), 2), np.int32)
    x = y = h = 0
    for i in order:
        w, k = int(sizes[i, 0]), int(sizes[i, 1])
        if x + w > width:
            x, y, h = 0, y + h, 0
        h = max(h, k)
        at[i] = x, y
        x += w
    return at, y + h


SMALL = 0.045


def one_block(p, lo, hi):
    """Screws, lights, clips: the whole part shares one block, laid out as seen from the front."""
    g = p.geo
    a, b = g.v[0][:, :2].min(0), g.v[0][:, :2].max(0)
    k = 2.0 / np.maximum(b - a, 1e-6)
    p.charts = None
    p.rect = np.array([1, 1], np.int32)
    p.lm = 1.0 + (g.v[0][:, :2] - a) * k
    p.front = (*(1 - a * k), *k)


def plan_part(p, texel):
    """Where each chart of a part lies in the part's own rectangle. All in 4 x 4 blocks (a compressed block never holds two
    charts), one texel of gutter all round."""
    g = p.geo
    d = p.res / texel
    uv, c = g.uv[0], g.c[0]
    lo = np.full((g.nc, 2), 1e9)
    hi = np.full((g.nc, 2), -1e9)
    np.minimum.at(lo, c, uv)
    np.maximum.at(hi, c, uv)
    used = hi[:, 0] >= lo[:, 0]
    lo[~used], hi[~used] = 0, 0
    span = hi - lo
    swap = span[:, 1] > span[:, 0]
    s2 = np.where(swap[:, None], span[:, ::-1], span)
    want = np.maximum(s2 * d, 2.0)
    # Edges of plates are strips metres long and a texel high: they may be coarser along, or they would waste a page.
    thin = s2[:, 1] * d < 2.5
    widest = max(14.0, float(want[~thin, 0].max()) if (~thin).any() else 14.0)
    want[thin, 0] = np.minimum(want[thin, 0], widest)
    want = np.minimum(want, 2040)
    if p.size < SMALL:
        return one_block(p, lo, hi)
    blocks = np.ceil((want + 2) / 4 - 1e-6).astype(np.int32)
    blocks[~used] = 0
    inner = np.maximum(blocks * 4 - 2.0, 0)  # use the whole of the blocks taken
    area = int((blocks[:, 0] * blocks[:, 1]).sum())
    w = max(int(blocks[:, 0].max()), int(math.ceil(math.sqrt(area * 1.08))))
    at, h = shelf(blocks, w)
    scale = np.where(s2 < 1e-7, 0, inner / np.maximum(s2, 1e-7))
    # texels = at*4 + 1 + (uv' - lo') * scale, uv' = uv with its axes swapped when the chart is turned
    lo2 = np.where(swap[:, None], lo[:, ::-1], lo)
    p.charts = np.concatenate([at * 4 + 1.0, lo2, scale, swap[:, None].astype(float)], 1)
    p.rect = np.array([w, h], np.int32)
    q = np.where(swap[c][:, None], uv[:, ::-1], uv)
    p.lm = p.charts[c, 0:2] + (q - p.charts[c, 2:4]) * p.charts[c, 4:6]


def plan(flat, size, texel):
    """The finest texel that fits the page. Each instance's corner (blocks) goes to flat.lm."""
    parts = list({id(p): p for p, *_ in flat.inst}.values())
    W = size // 4
    while True:
        for p in parts:
            plan_part(p, texel)
        sizes = np.array([p.rect for p, *_ in flat.inst])
        if sizes[:, 0].max() <= W:
            at, h = shelf(sizes, W)
            if h <= W:
                flat.lm = at
                log(f"lightmap {size}: {texel * 1000:.1f} mm a texel, {h / W * 100:.0f} % high, {(sizes[:, 0] * sizes[:, 1]).sum() / W / W * 100:.0f} % full")
                return texel
        texel *= 1.05


# ------------------------------------------------------------ one mesh of everything
def expand(flat, size):
    """The whole module as one mesh in station space, as the game will build it."""
    V, N, L, A, T = [], [], [], [], []
    nv = 0
    for (p, M, mats, node), at in zip(flat.inst, flat.lm):
        g = p.geo
        if flat.baked.get(node):
            M = flat.baked[node] @ M
        R, t = np.array(M.to_3x3()), np.array(M.translation)
        V.append(g.v[0] @ R.T + t)
        n = g.n[0] @ np.linalg.inv(R)
        N.append(n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9))
        L.append((p.lm + at * 4) / size)
        A.append(np.array([albedo(mats.get(s, s)) for s in g.slots])[g.m[0]])
        T.append(g.t[0] + nv)
        nv += g.nv
    return tuple(np.concatenate(x) for x in (V, N, L, A, T))


def albedo(name):
    m = MATERIALS[name]
    return lin(m["c"]) * (0.75 if m["m"] > 0.5 else 1.0)


def mesh_object(name, V, T, N=None, uv=None, colors=None):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(V))
    me.vertices.foreach_set("co", V.astype(np.float32).ravel())
    me.loops.add(len(T) * 3)
    me.loops.foreach_set("vertex_index", T.astype(np.int32).ravel())
    me.polygons.add(len(T))
    me.polygons.foreach_set("loop_start", np.arange(0, len(T) * 3, 3, dtype=np.int32))
    if uv is not None:
        l = me.uv_layers.new(name="lm")
        l.uv.foreach_set("vector", uv[T.ravel()].astype(np.float32).ravel())
    for k, c in (colors or {}).items():
        at = me.attributes.new(k, "FLOAT_COLOR", "POINT")
        at.data.foreach_set("color", np.concatenate([c, np.ones((len(c), 1))], 1).astype(np.float32).ravel())
    me.update(calc_edges=True)
    if N is not None:
        me.polygons.foreach_set("use_smooth", np.ones(len(T), bool))
        me.normals_split_custom_set_from_vertices(N.astype(np.float32))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def setup(samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    pr = bpy.context.preferences.addons["cycles"].preferences
    try:
        pr.compute_device_type = "METAL"
        pr.refresh_devices()
        for d in pr.devices:
            d.use = d.type == "METAL"
        s.cycles.device = "GPU" if any(d.use for d in pr.devices) else "CPU"
    except TypeError:
        s.cycles.device = "CPU"
    # Leave the machine usable: other work runs on it too.
    s.render.threads_mode, s.render.threads = "FIXED", 6
    c = s.cycles
    c.samples = samples
    c.use_adaptive_sampling = False
    c.max_bounces, c.diffuse_bounces = 14, 14  # white walls: light goes round many times
    c.glossy_bounces = c.transmission_bounces = c.transparent_max_bounces = 0
    c.caustics_reflective = c.caustics_refractive = False
    c.sample_clamp_indirect = 8
    c.seed = 7
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    for n in s.world.node_tree.nodes:
        if n.type == "BACKGROUND":
            n.inputs[0].default_value = (0, 0, 0, 1)
    return s


def bake_material():
    m = bpy.data.materials.new("bake")
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out, bsdf, at, tex = (t.nodes.new(n) for n in ("ShaderNodeOutputMaterial", "ShaderNodeBsdfDiffuse", "ShaderNodeAttribute", "ShaderNodeTexImage"))
    at.attribute_name = "albedo"
    t.links.new(at.outputs["Color"], bsdf.inputs["Color"])
    t.links.new(bsdf.outputs[0], out.inputs["Surface"])
    t.nodes.active = tex
    return m, tex


def image(name, w, h):
    return bpy.data.images.new(name, w, h, alpha=False, float_buffer=True, is_data=True)


def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)[:, :, :3].copy()


def lamps_for(flat, layer):
    obs = []
    for w, h, power, color, lay, spread, M in flat.lamps:
        if lay != layer:
            continue
        L = bpy.data.lights.new("lamp", "AREA")
        L.shape, L.size, L.size_y = "RECTANGLE", w, h
        L.color = color
        L.spread = math.radians(spread)
        L.energy = power * w * h * math.pi  # power: radiance / pi of a flat lamp of this size
        o = bpy.data.objects.new("lamp", L)
        o.matrix_world = M @ Matrix.Rotation(math.pi, 4, "X")  # an area lamp shines along its −z
        o.visible_camera = False
        bpy.context.scene.collection.objects.link(o)
        obs.append(o)
    return obs


def bake(ob, tex, w, h, samples, margin):
    s = bpy.context.scene
    img = image("bake", w, h)
    tex.image = img
    s.cycles.samples = samples
    b = s.render.bake
    b.use_pass_direct = b.use_pass_indirect = True
    b.use_pass_color = False
    b.margin, b.margin_type = margin, "EXTEND"
    b.use_clear = True
    for o in s.collection.objects:
        o.select_set(o is ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
    a = pixels(img)
    bpy.data.images.remove(img)
    return a


def denoise(rgb, guide_albedo, guide_normal, tmp):
    """Open Image Denoise, through the compositor. The guides keep it from smearing one chart into its neighbour."""
    h, w = rgb.shape[:2]
    s = bpy.data.scenes.new("denoise")
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100
    s.render.engine = "BLENDER_WORKBENCH"
    s.camera = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    s.collection.objects.link(s.camera)
    s.view_settings.view_transform = "Raw"
    g = bpy.data.node_groups.new("dn", "CompositorNodeTree")
    g.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    s.compositing_node_group = g
    s.render.use_compositing = True
    dn, out = g.nodes.new("CompositorNodeDenoise"), g.nodes.new("NodeGroupOutput")
    imgs = []
    for a, sock in ((rgb, "Image"), (guide_albedo, "Albedo"), (guide_normal, "Normal")):
        i = image("dn-" + sock, w, h)
        i.pixels.foreach_set(np.concatenate([a, np.ones((h, w, 1))], 2).astype(np.float32).ravel())
        i.update()
        n = g.nodes.new("CompositorNodeImage")
        n.image = i
        g.links.new(n.outputs["Image"], dn.inputs[sock])
        imgs.append(i)
    dn.inputs["HDR"].default_value = True
    dn.inputs["Prefilter"].default_value = "None"
    g.links.new(dn.outputs[0], out.inputs[0])
    f = s.render.image_settings
    f.file_format, f.color_depth, f.color_mode = "OPEN_EXR", "32", "RGB"
    s.render.filepath = tmp
    bpy.ops.render.render(write_still=True, scene=s.name)
    r = bpy.data.images.load(tmp)
    r.colorspace_settings.name = "Non-Color"
    a = pixels(r)
    for i in imgs + [r]:
        bpy.data.images.remove(i)
    bpy.data.scenes.remove(s)
    return a


def guides(flat, size):
    """Per chart: a colour of its own and its mean normal, over the blocks it owns."""
    alb = np.zeros((size, size, 3), np.float32)
    nor = np.zeros((size, size, 3), np.float32)
    rnd = np.random.default_rng(3)
    for (p, M, _, node), at in zip(flat.inst, flat.lm):
        g = p.geo
        if flat.baked.get(node):
            M = flat.baked[node] @ M
        if p.charts is None:
            p.mean, p.boxes = np.array([[0, 0, 1.0]]), np.array([[0, 0, 4, 4]])
        elif getattr(p, "boxes_for", None) != size:
            p.boxes_for = size
            p.mean = np.zeros((g.nc, 3))
            np.add.at(p.mean, g.c[0], g.n[0])
            p.mean /= np.maximum(np.linalg.norm(p.mean, axis=1, keepdims=True), 1e-6)
            c = p.charts
            hi = np.zeros((g.nc, 2))
            np.maximum.at(hi, g.c[0], p.lm)
            p.boxes = np.stack([c[:, 0] - 1, c[:, 1] - 1, np.ceil(hi[:, 0] + 1), np.ceil(hi[:, 1] + 1)], 1).astype(int)
        mn = p.mean @ np.array(M.to_3x3()).T
        off = np.array([at[0] * 4, at[1] * 4] * 2)
        for (x0, y0, x1, y1), n in zip(p.boxes + off, mn):
            alb[y0:y1, x0:x1] = rnd.random(3)
            nor[y0:y1, x0:x1] = n
    return alb, nor


def covered(ob, tex, size):
    """Which texels lie under something stuck to them (a switch's plate on its panel). They see no light at all, and at a centimetre a
    texel their black would show as soot round every part."""
    m = ob.data.materials[0]
    t = m.node_tree
    out = next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL")
    old = out.inputs["Surface"].links[0].from_socket
    ao, em = t.nodes.new("ShaderNodeAmbientOcclusion"), t.nodes.new("ShaderNodeEmission")
    ao.samples, ao.inputs["Distance"].default_value = 8, 0.007
    t.links.new(ao.outputs["AO"], em.inputs["Color"])
    t.links.new(em.outputs[0], out.inputs["Surface"])
    s = bpy.context.scene
    img = image("covered", size, size)
    tex.image = img
    s.cycles.samples = 4
    s.render.bake.margin = 0
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type="EMIT")
    a = pixels(img)[:, :, 0]
    bpy.data.images.remove(img)
    t.links.new(old, out.inputs["Surface"])
    t.nodes.remove(ao), t.nodes.remove(em)
    return a < 0.3


def fill(rgb, bad, alb, steps=24, smooth=40):
    """Bad texels take their lit neighbours' light, never across into another chart (each has its own guide colour), and are then
    evened out until no trace is left of which neighbour it came from."""
    rgb, todo = rgb.copy(), bad.copy()
    key = (alb * 1e6).astype(np.int64).sum(2)
    sides = [(ax, d, np.roll(key, d, ax) == key) for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1))]

    def around(ok):
        w, acc = np.zeros(bad.shape, np.float32), np.zeros_like(rgb)
        for ax, d, same in sides:
            k = (np.roll(ok, d, ax) & same).astype(np.float32)
            w += k
            acc += np.roll(rgb, d, ax) * k[..., None]
        return w, acc
    for _ in range(steps):
        w, acc = around(~todo)
        f = todo & (w > 0)
        if not f.any():
            break
        rgb[f] = acc[f] / w[f][:, None]
        todo &= ~f
    done = bad & ~todo
    for _ in range(smooth):
        w, acc = around(~todo)
        f = done & (w > 0)
        rgb[f] = acc[f] / w[f][:, None]
    return rgb


# ------------------------------------------------------------ light in the air
def grid_of(lo, hi, cell):
    n = np.maximum(np.round((np.array(hi) - lo) / cell).astype(int) + 1, 2)
    axes = [np.linspace(lo[k], hi[k], n[k]) for k in range(3)]
    z, y, x = np.meshgrid(axes[2], axes[1], axes[0], indexing="ij")
    return n, np.stack([x.ravel(), y.ravel(), z.ravel()], 1)


DIRS = np.array([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], float)


def probe_mesh(P):
    """Six 8 mm squares round every grid point, each with 4 x 4 texels of its own."""
    k = len(P) * 6
    side = 1 << math.ceil(math.log2(math.sqrt(k * 16)))
    per = side // 4
    e = 0.004
    q = []
    for d in DIRS:
        a = np.array([0, 1.0, 0]) if abs(d[1]) < 0.5 else np.array([1.0, 0, 0])
        b = np.cross(d, a)
        q.append(np.stack([d * e - a * e - b * e, d * e + a * e - b * e, d * e + a * e + b * e, d * e - a * e + b * e]))
    V = (P[:, None, None] + np.stack(q)[None]).reshape(-1, 3)
    i = np.arange(k)
    c = np.array([[0.5, 0.5], [3.5, 0.5], [3.5, 3.5], [0.5, 3.5]])
    uv = (np.stack([(i % per) * 4, (i // per) * 4], 1)[:, None] + c[None]).reshape(-1, 2) / side
    f = i[:, None] * 4  # a × b = d, so a → b winds the right way round
    T = np.concatenate([f + [0, 1, 2], f + [0, 2, 3]])
    ob = mesh_object("probes", V, T, uv=uv, colors={"albedo": np.full((len(V), 3), 0.5)})
    for a in ("visible_camera", "visible_diffuse", "visible_glossy", "visible_transmission", "visible_shadow", "visible_volume_scatter"):
        setattr(ob, a, False)
    return ob, side, per


def probe_fit(img, count, per):
    """Light in six directions → its mean colour and one direction (of luminance)."""
    i = np.arange(count * 6)
    cx, cy = (i % per) * 4, (i // per) * 4
    s = sum(img[cy + a, cx + b] for a in (1, 2) for b in (1, 2)) / 4
    s = s.reshape(count, 6, 3)
    lum = s @ LUM
    mean = np.maximum(lum.mean(1), 1e-5)
    d = np.stack([(lum[:, 0] - lum[:, 1]), (lum[:, 2] - lum[:, 3]), (lum[:, 4] - lum[:, 5])], 1) / 2 / mean[:, None]
    k = np.linalg.norm(d, axis=1, keepdims=True)
    return s.mean(1), np.where(k > 0.9, d / np.maximum(k, 1e-6) * 0.9, d)


def spread(n, ok, *fields):
    """Points that sit inside a wall or a rack take the light of the nearest good ones."""
    shape = (n[2], n[1], n[0])
    ok = ok.reshape(shape).copy()
    fs = [f.reshape(*shape, -1).copy() for f in fields]
    for _ in range(12):
        if ok.all():
            break
        w = np.zeros(shape)
        acc = [np.zeros_like(f) for f in fs]
        for ax in range(3):
            for s in (1, -1):
                k = np.roll(ok, s, ax).astype(float)
                sl = [slice(None)] * 3
                sl[ax] = 0 if s == 1 else -1
                k[tuple(sl)] = 0
                w += k
                for a, f in zip(acc, fs):
                    a += np.roll(f, s, ax) * k[..., None]
        fill = (~ok) & (w > 0)
        for a, f in zip(acc, fs):
            f[fill] = a[fill] / w[fill][:, None]
        ok |= fill
    return [f.reshape(-1, f.shape[-1]) for f in fs]
