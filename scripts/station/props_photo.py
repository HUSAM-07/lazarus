"""Two pictures the props carry: the lake on the crew's photo print, and the Earth on the camera's screen. Rendered here so that
nothing has to be fetched. Blender's side of `node scripts/props-build.mjs --stage photo`; writes lake.png and earth.png to argv[-1]."""
import math
import os
import sys
import numpy as np
import bpy
from mathutils import noise, Vector

OUT = sys.argv[-1]
S = bpy.context.scene


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global S
    S = bpy.context.scene
    S.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = d.type != "CPU"
    S.cycles.device = "GPU"
    S.cycles.use_denoising = True
    S.cycles.seed = 3
    S.render.image_settings.file_format = "PNG"


def mat(name, color, rough=0.8, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    return m, m.node_tree, b


def mesh(name, v, f, m, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata(v, [], f)
    me.materials.append(m)
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    o = bpy.data.objects.new(name, me)
    S.collection.objects.link(o)
    return o


def camera(at, to, lens, w, h, samples):
    c = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    c.location = at
    c.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    c.data.lens = lens
    c.data.clip_end = 1e6
    S.collection.objects.link(c)
    S.camera = c
    S.render.resolution_x, S.render.resolution_y, S.cycles.samples = w, h, samples


def land(x, y):
    """Metres. The lake is a long bowl; beyond it hills, then a range."""
    shore = 26 * noise.noise(Vector((x * 0.012, y * 0.012, 3))) + 9 * noise.noise(Vector((x * 0.05, y * 0.05, 7)))
    far = max(0.0, (y - 420 + shore * 2) / 900)
    side = max(0.0, (abs(x - 30) - 210 - shore * 1.5) / 260)
    d = max(far, side)
    if d <= 0:
        return -3.0
    r = noise.multi_fractal(Vector((x * 0.00062 + 4.1, y * 0.00062, 1.7)), 1.0, 2.1, 8)
    ridge = noise.ridged_multi_fractal(Vector((x * 0.0005 + 1.2, y * 0.0005 + 2.2, 0.3)), 0.95, 2.1, 9, 1.0, 2.0)
    return -3 + 7 * min(1, d * 14) + 130 * min(1, d) ** 1.4 * (0.4 + r * 0.5) + 640 * max(0.0, min(1.5, d - 0.45)) ** 1.3 * (0.25 + ridge * 0.42)


def lake():
    clear()
    w = S.world = bpy.data.worlds.new("w")
    w.use_nodes = True
    nt = w.node_tree
    sky = nt.nodes.new("ShaderNodeTexSky")
    print("[props] sky types", [e.identifier for e in sky.bl_rna.properties["sky_type"].enum_items])
    sky.sky_type = "MULTIPLE_SCATTERING" if "MULTIPLE_SCATTERING" in [e.identifier for e in sky.bl_rna.properties["sky_type"].enum_items] else "NISHITA"
    sky.sun_elevation, sky.sun_rotation, sky.sun_disc = math.radians(13), math.radians(-128), True
    # thin high cloud, brighter towards the light
    tc, mp, no, ra, mx = (nt.nodes.new(k) for k in ("ShaderNodeTexCoord", "ShaderNodeMapping", "ShaderNodeTexNoise", "ShaderNodeValToRGB", "ShaderNodeMix"))
    mx.data_type = "RGBA"
    mp.inputs["Scale"].default_value = (1.4, 1.4, 7.5)
    no.inputs["Scale"].default_value, no.inputs["Detail"].default_value, no.inputs["Distortion"].default_value = 2.1, 9, 0.5
    ra.color_ramp.elements[0].position, ra.color_ramp.elements[1].position = 0.5, 0.78
    ra.color_ramp.elements[1].color = (0.75, 0.75, 0.75, 1)
    nt.links.new(tc.outputs["Generated"], mp.inputs[0]), nt.links.new(mp.outputs[0], no.inputs["Vector"]), nt.links.new(no.outputs[0], ra.inputs[0])
    nt.links.new(ra.outputs[0], mx.inputs[0]), nt.links.new(sky.outputs[0], mx.inputs[6])
    mx.inputs[7].default_value = (4.6, 3.9, 3.5, 1)
    nt.links.new(mx.outputs[2], nt.nodes["Background"].inputs[0])
    nt.nodes["Background"].inputs[1].default_value = 0.2

    # Ground: rock, scree and snow by height and slope; grass low down.
    n = 520
    X = np.linspace(-1500, 1700, n)
    Y = 40 + 3400 * np.linspace(0, 1, n) ** 1.7
    v = [(float(x), float(y), land(float(x), float(y))) for y in Y for x in X]
    f = [(i * n + j, i * n + j + 1, i * n + n + j + 1, i * n + n + j) for i in range(n - 1) for j in range(n - 1)]
    g, t, b = mat("ground", (0.2, 0.2, 0.18), 0.95)
    geo, sep, nz, r1, r2, mix, mix2, add = (t.nodes.new(k) for k in ("ShaderNodeNewGeometry", "ShaderNodeSeparateXYZ", "ShaderNodeTexNoise", "ShaderNodeMapRange", "ShaderNodeMapRange", "ShaderNodeMix", "ShaderNodeMix", "ShaderNodeMath"))
    pos = t.nodes.new("ShaderNodeSeparateXYZ")
    mix.data_type = mix2.data_type = "RGBA"
    t.links.new(geo.outputs["Position"], pos.inputs[0]), t.links.new(geo.outputs["Normal"], sep.inputs[0])
    nz.inputs["Scale"].default_value, nz.inputs["Detail"].default_value = 0.012, 9
    t.links.new(geo.outputs["Position"], nz.inputs["Vector"])
    add.operation = "MULTIPLY_ADD"
    t.links.new(nz.outputs[0], add.inputs[0])
    add.inputs[1].default_value = 260
    t.links.new(pos.outputs[2], add.inputs[2])
    for q, lo, hi in ((r1, 330, 420), (r2, 150, 230)):
        q.inputs[1].default_value, q.inputs[2].default_value = lo, hi
        t.links.new(add.outputs[0], q.inputs[0])
    steep = t.nodes.new("ShaderNodeMapRange")
    steep.inputs[1].default_value, steep.inputs[2].default_value = 0.52, 0.72
    t.links.new(sep.outputs[2], steep.inputs[0])
    m2 = t.nodes.new("ShaderNodeMath")
    m2.operation = "MULTIPLY"
    t.links.new(r1.outputs[0], m2.inputs[0]), t.links.new(steep.outputs[0], m2.inputs[1])
    mix.inputs[6].default_value, mix.inputs[7].default_value = (0.045, 0.06, 0.022, 1), (0.16, 0.145, 0.135, 1)
    t.links.new(r2.outputs[0], mix.inputs[0])
    t.links.new(mix.outputs[2], mix2.inputs[6])
    mix2.inputs[7].default_value = (0.82, 0.85, 0.9, 1)
    t.links.new(m2.outputs[0], mix2.inputs[0]), t.links.new(mix2.outputs[2], b.inputs["Base Color"])
    mesh("land", v, f, g, True)

    # Pines: a few shapes of drooping whorls, set out where the ground is low and not too steep.
    gm, gt, gb = mat("pine", (0.022, 0.045, 0.02), 0.9)
    oi, hs = gt.nodes.new("ShaderNodeObjectInfo"), gt.nodes.new("ShaderNodeValToRGB")
    hs.color_ramp.elements[0].color, hs.color_ramp.elements[1].color = (0.012, 0.028, 0.013, 1), (0.05, 0.075, 0.022, 1)
    gt.links.new(oi.outputs["Random"], hs.inputs[0]), gt.links.new(hs.outputs[0], gb.inputs["Base Color"])
    rng = np.random.default_rng(5)
    pines = []
    for k in range(4):
        pv, pf = [], []
        rows = 26
        for i in range(rows):
            u = i / rows
            z, r = 0.8 + 11.2 * u, (2.3 * (1 - u) ** 0.85 + 0.12) * rng.uniform(0.8, 1.15)
            m = 13
            for j in range(m):
                a = 2 * math.pi * (j + rng.uniform(-0.3, 0.3)) / m + i
                q = r * rng.uniform(0.6, 1.1)
                o = len(pv)
                ca, sa = math.cos(a), math.sin(a)
                wd = 0.5 * (1 - u) + 0.14
                pv += [(0, 0, z + 0.25), (ca * q * 0.6 - sa * wd, sa * q * 0.6 + ca * wd, z - 0.1 * q), (ca * q, sa * q, z - 0.42 * q), (ca * q * 0.6 + sa * wd, sa * q * 0.6 - ca * wd, z - 0.1 * q)]
                pf.append((o, o + 1, o + 2, o + 3))
        o = mesh(f"pine{k}", pv, pf, gm)
        o.location = (0, -500, -100)
        pines.append(o.data)
    n = 0
    while n < 9000:
        y = 60 + 1500 * rng.random() ** 1.6
        x = 30 + (rng.random() - 0.5) * (1100 + y)
        z = land(x, y)
        if not (0.4 < z < 190 + 60 * rng.random()) or abs(land(x + 6, y) - z) > 9 or noise.noise(Vector((x * 0.02, y * 0.02, 9))) < -0.28:
            n += 0.05
            continue
        o = bpy.data.objects.new("p", pines[n and int(n) % 4])
        s = rng.uniform(0.7, 1.75)
        o.location, o.rotation_euler, o.scale = (x, y, z - 0.4), (0, 0, rng.uniform(0, 6.28)), (s, s, s * rng.uniform(0.9, 1.25))
        S.collection.objects.link(o)
        n += 1

    # Water: nearly still.
    wm, wt, wb = mat("water", (0.006, 0.014, 0.014), 0.035)
    wb.inputs["IOR"].default_value = 1.33
    nn, bp, tc, mp = (wt.nodes.new(k) for k in ("ShaderNodeTexNoise", "ShaderNodeBump", "ShaderNodeNewGeometry", "ShaderNodeMapping"))
    mp.inputs["Scale"].default_value = (0.9, 0.22, 1)
    nn.inputs["Scale"].default_value, nn.inputs["Detail"].default_value = 1.1, 5
    bp.inputs["Strength"].default_value, bp.inputs["Distance"].default_value = 0.10, 0.25
    wt.links.new(tc.outputs["Position"], mp.inputs[0]), wt.links.new(mp.outputs[0], nn.inputs["Vector"]), wt.links.new(nn.outputs[0], bp.inputs["Height"]), wt.links.new(bp.outputs[0], wb.inputs["Normal"])
    mesh("water", [(-4000, -60, 0), (4000, -60, 0), (4000, 4000, 0), (-4000, 4000, 0)], [(0, 1, 2, 3)], wm)

    # A jetty from where the picture was taken, posts, and a red boat tied to it.
    pm, pt, pb = mat("plank", (0.17, 0.125, 0.085), 0.85)
    oi, vr = pt.nodes.new("ShaderNodeObjectInfo"), pt.nodes.new("ShaderNodeValToRGB")
    vr.color_ramp.elements[0].color, vr.color_ramp.elements[1].color = (0.10, 0.078, 0.06, 1), (0.25, 0.2, 0.15, 1)
    pt.links.new(oi.outputs["Random"], vr.inputs[0]), pt.links.new(vr.outputs[0], pb.inputs["Base Color"])

    def block(x, y, z, a, b_, c, m, rot=0.0):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z), rotation=(0, 0, rot))
        o = bpy.context.object
        o.scale = (a, b_, c)
        o.data.materials.append(m)
        k = o.modifiers.new("b", "BEVEL")
        k.width, k.segments = 0.012, 2
        return o
    for i in range(62):
        block(-1.35 + rng.uniform(-0.02, 0.02), -1.5 + i * 0.158, 0.52 + rng.uniform(-0.004, 0.004), 1.5, 0.142, 0.035, pm, rng.uniform(-0.008, 0.008))
    for y in (1.4, 4.6, 8.0):
        for x in (-2.15, -0.55):
            block(x, y, 0.35, 0.13, 0.13, 1.35, pm)
    hv, hf = [], []
    ns, nr = 40, 14
    for i in range(ns + 1):
        u = i / ns * 2 - 1
        w = 0.62 * max(0, 1 - abs(u) ** 2.6) ** 0.62
        lift = 0.2 * abs(u) ** 3
        for j in range(nr + 1):
            a = math.pi * j / nr
            hv.append((u * 2.1, -math.cos(a) * w, 0.36 + lift - math.sin(a) ** 0.8 * (0.42 + lift)))
    for i in range(ns):
        for j in range(nr):
            q = i * (nr + 1) + j
            hf.append((q, q + 1, q + nr + 2, q + nr + 1))
    bm = mat("boat", (0.42, 0.035, 0.022), 0.32)[0]
    im = mat("inside", (0.33, 0.21, 0.11), 0.6)[0]
    hull = mesh("boat", hv, hf, bm, True)
    hull.data.materials.append(im)
    so = hull.modifiers.new("s", "SOLIDIFY")
    so.thickness, so.material_offset = 0.03, 1
    hull.location, hull.rotation_euler = (0.75, 5.7, 0.02), (0, 0.0, 1.36)
    for u in (-0.9, 0.1, 1.0):
        o = block(0.75 + math.cos(1.36) * u, 5.7 + math.sin(1.36) * u, 0.28, 0.24, 1.0, 0.03, im, 1.36)
    camera((0.35, -2.3, 2.0), (0.9, 40, 5.2), 30, 1500, 1000, 128)
    S.view_settings.view_transform = "AgX"
    S.view_settings.look = "AgX - Medium High Contrast"
    S.view_settings.exposure = 0.35
    S.render.filepath = os.path.join(OUT, "lake.png")
    bpy.ops.render.render(write_still=True)


def earth():
    clear()
    R = 6371.0
    w = S.world = bpy.data.worlds.new("w")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=512, ring_count=256, radius=R, location=(0, 0, -R))
    o = bpy.context.object
    bpy.ops.object.shade_smooth()
    m, t, b = mat("sea", (0.01, 0.04, 0.11), 0.35)
    tc = t.nodes.new("ShaderNodeNewGeometry")

    def noisy(scale, detail, lo, hi, dist=0.0):
        a, r = t.nodes.new("ShaderNodeTexNoise"), t.nodes.new("ShaderNodeMapRange")
        a.inputs["Scale"].default_value, a.inputs["Detail"].default_value, a.inputs["Distortion"].default_value = scale, detail, dist
        a.inputs["Roughness"].default_value = 0.62
        r.inputs[1].default_value, r.inputs[2].default_value = lo, hi
        t.links.new(tc.outputs["Position"], a.inputs["Vector"]), t.links.new(a.outputs[0], r.inputs[0])
        return r.outputs[0]
    prev = None
    for col, fac in (((0.24, 0.17, 0.09, 1), noisy(0.0011, 12, 0.545, 0.56)), ((0.86, 0.9, 0.95, 1), noisy(0.0042, 14, 0.50, 0.74, 1.2)), ((0.9, 0.93, 0.97, 1), noisy(0.02, 14, 0.56, 0.72, 0.6))):
        x = t.nodes.new("ShaderNodeMix")
        x.data_type = "RGBA"
        x.inputs[7].default_value = col
        t.links.new(fac, x.inputs[0])
        if prev:
            t.links.new(prev, x.inputs[6])
        else:
            x.inputs[6].default_value = (0.012, 0.045, 0.12, 1)
        prev = x.outputs[2]
    t.links.new(prev, b.inputs["Base Color"])
    o.data.materials.append(m)
    # the air: a thin blue rim
    bpy.ops.mesh.primitive_uv_sphere_add(segments=512, ring_count=256, radius=R + 55, location=(0, 0, -R))
    a = bpy.context.object
    bpy.ops.object.shade_smooth()
    am = bpy.data.materials.new("air")
    am.use_nodes = True
    at = am.node_tree
    at.nodes.clear()
    ou, mx, tr, em, lw, pw = (at.nodes.new(k) for k in ("ShaderNodeOutputMaterial", "ShaderNodeMixShader", "ShaderNodeBsdfTransparent", "ShaderNodeEmission", "ShaderNodeLayerWeight", "ShaderNodeMath"))
    em.inputs[0].default_value, em.inputs[1].default_value = (0.16, 0.42, 1.0, 1), 1.0
    lw.inputs[0].default_value = 0.5
    pw.operation, pw.inputs[1].default_value = "POWER", 9
    at.links.new(lw.outputs["Facing"], pw.inputs[0]), at.links.new(pw.outputs[0], mx.inputs[0]), at.links.new(tr.outputs[0], mx.inputs[1]), at.links.new(em.outputs[0], mx.inputs[2]), at.links.new(mx.outputs[0], ou.inputs[0])
    a.data.materials.append(am)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = 5, 0.009
    sun.rotation_euler = (math.radians(52), 0, math.radians(35))
    S.collection.objects.link(sun)
    camera((0, 0, 420), (0, 1500, -120), 34, 960, 640, 48)
    S.view_settings.view_transform = "AgX"
    S.view_settings.look = "AgX - Medium High Contrast"
    S.render.filepath = os.path.join(OUT, "earth.png")
    bpy.ops.render.render(write_still=True)


for f in (lake, earth):
    if "--only" not in sys.argv or f.__name__ in sys.argv:
        f()
print("[props] pictures written")
