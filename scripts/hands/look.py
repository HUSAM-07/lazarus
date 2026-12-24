"""Pictures of the sculpt in Blender, to judge it before anything is baked."""
import math
import bpy
from mathutils import Vector


def setup(samples=12):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = True
    s.cycles.device = "GPU"
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.view_settings.view_transform = "Standard"
    return s


def skin_material(attr=None):
    m = bpy.data.materials.new("skin")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.56, 0.335, 0.23, 1)
    b.inputs["Roughness"].default_value = 0.45
    b.inputs["Subsurface Weight"].default_value = 0.0
    b.inputs["Subsurface Radius"].default_value = (1.0, 0.35, 0.18)
    b.inputs["Subsurface Scale"].default_value = 0.0012
    if attr:
        a = nt.nodes.new("ShaderNodeAttribute")
        a.attribute_name = attr
        nt.links.new(a.outputs["Color"], b.inputs["Base Color"])
    return m


def shots(path, views, target=(0, -0.06, 0), size=(800, 800), lens=85, dist=0.95, world=0.25):
    s = bpy.context.scene
    s.render.resolution_x, s.render.resolution_y = size
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.76, 0.8, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = world
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = lens
    cam.data.clip_start = 0.01
    s.collection.objects.link(cam)
    s.camera = cam
    lamp = bpy.data.objects.new("key", bpy.data.lights.new("key", "AREA"))
    lamp.data.energy, lamp.data.size = 5, 0.3
    s.collection.objects.link(lamp)
    for name, d, up, ld in views:
        t = Vector(target)
        cam.location = t + Vector(d).normalized() * dist
        cam.rotation_euler = (t - cam.location).to_track_quat("-Z", "Y").to_euler()
        # Roll so that `up` is up in the picture.
        q = (t - cam.location).to_track_quat("-Z", "Y")
        y = q @ Vector((0, 1, 0))
        f = (t - cam.location).normalized()
        u = (Vector(up) - f * f.dot(Vector(up))).normalized()
        roll = math.atan2(y.cross(u).dot(f), y.dot(u))
        from mathutils import Quaternion
        cam.rotation_euler = (Quaternion(f, roll) @ q).to_euler()
        lamp.location = t + Vector(ld).normalized() * 0.6
        lamp.rotation_euler = (t - lamp.location).to_track_quat("-Z", "Y").to_euler()
        s.render.filepath = f"{path}-{name}.png"
        bpy.ops.render.render(write_still=True)
    sheet(path, [v[0] for v in views])


def sheet(path, names, cols=2):
    """The pictures side by side in one."""
    import numpy as np
    ims = []
    for n in names:
        im = bpy.data.images.load(f"{path}-{n}.png")
        w, h = im.size
        px = np.empty(w * h * 4, np.float32)
        im.pixels.foreach_get(px)
        ims.append(px.reshape(h, w, 4))
        bpy.data.images.remove(im)
    rows = [np.concatenate(ims[i:i + cols], 1) for i in range(0, len(ims), cols)]
    rows = [np.pad(r, ((0, 0), (0, rows[0].shape[1] - r.shape[1]), (0, 0))) for r in rows]
    full = np.concatenate(rows[::-1], 0)
    out = bpy.data.images.new("sheet", full.shape[1], full.shape[0])
    out.pixels.foreach_set(full.ravel())
    out.filepath_raw = f"{path}.png"
    out.file_format = "PNG"
    out.save()
    import os
    for n in names:
        os.remove(f"{path}-{n}.png")
