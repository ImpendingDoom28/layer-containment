"""Render a turntable of a GLB for visual inspection (Blender, headless).

Usage: Blender --background --python scripts/render-model-turntable.py -- \
    <in.glb> <out-prefix> [segs]
"""

import math
import sys

import bpy
import mathutils

argv = sys.argv[sys.argv.index("--") + 1:]
in_path, out_prefix = argv[0], argv[1]
segs = int(argv[2]) if len(argv) > 2 else 6

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=in_path)

# Frame the whole scene from a 3/4 elevated view, then orbit.
objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
lo = mathutils.Vector((1e9, 1e9, 1e9))
hi = mathutils.Vector((-1e9, -1e9, -1e9))
for o in objs:
    for corner in o.bound_box:
        w = o.matrix_world @ mathutils.Vector(corner)
        lo = mathutils.Vector(map(min, lo, w))
        hi = mathutils.Vector(map(max, hi, w))
center = (lo + hi) / 2
radius = (hi - lo).length / 2

scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.render.resolution_x = 640
scene.render.resolution_y = 480
scene.render.film_transparent = True

# Simple three-point lighting so the materials read.
for name, loc, energy in [
    ("key", (center.x + radius * 2, center.y - radius * 2, center.z + radius * 2), 4.0),
    ("fill", (center.x - radius * 2, center.y + radius, center.z + radius), 1.5),
    ("rim", (center.x, center.y + radius * 2, center.z + radius * 1.5), 2.0),
]:
    light_data = bpy.data.lights.new(name=name, type="AREA")
    light_data.energy = energy * radius * radius
    light_data.size = radius * 2
    light_obj = bpy.data.objects.new(name=name, object_data=light_data)
    light_obj.location = loc
    scene.collection.objects.link(light_obj)

cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 50
cam_obj = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam_obj)
scene.camera = cam_obj

dist = radius * 2.6
elev = math.radians(28)
for i in range(segs):
    ang = 2 * math.pi * i / segs
    cam_obj.location = (
        center.x + dist * math.cos(elev) * math.cos(ang),
        center.y + dist * math.cos(elev) * math.sin(ang),
        center.z + dist * math.sin(elev),
    )
    direction = center - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = f"{out_prefix}_{i:02d}.png"
    bpy.ops.render.render(write_still=True)
    print(f"rendered {scene.render.filepath}")