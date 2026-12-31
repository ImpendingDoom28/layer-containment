"""Generate Basic and Troop in Blender. See docs/model-refresh.md for commands."""

import runpy
import sys
from pathlib import Path

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from model_kit import COAT, FINISHES, FRAME, GAP, STEEL, Shells, clipped, finish, link, xyz

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "public/assets/models"
BLUE = "Basic energy"
GREEN = "Troop energy"
BASIC_SCALE = .9
TROOP_SCALE = .8 / 1.15
BORE_HEIGHT = .0331
MUZZLE_Z = 1.071
HIP_TO_GROUND = .465
# Game-space camera offset, then (position, watts, width) per square area light.
PAIR_VIEW = (3, 3.6, 5)
SOFTBOXES = [((-3, 4, 4), 520, 4), ((3, 2, 1), 200, 3), ((1, 3, -4), 620, 3)]


def basic():
    root = link("Tower_Basic_ROOT", location=(-3, 0, -3))
    yaw = link("Azimuth", root, (0, .38, 0))
    gun = link("Elevation", yaw, (0, .34, 0))
    base = Shells(root, BASIC_SCALE)
    base.plate(COAT, (0, .065, 0), (1, .13, 1), .114, .023)
    base.plate(FRAME, (0, .145, 0), (.866, .061, .866), .128, .012)
    base.lathe(COAT, (0, 0, 0), "y", 12, [
        (.17, .396, .78), (.24, .396, .96), (.27, .364, 1)])
    base.lathe(FRAME, (0, 0, 0), "y", 16, [
        (.26, .319, .7), (.29, .319, .84), (.30, .282, .7), (.36, .282, .9)])
    base.lathe(STEEL, (0, 0, 0), "y", 20, [
        (.302, .293, .76), (.311, .308, 1), (.333, .308, .94)], wear={0: .95, 1: .28})
    for x in (-.324, .324):
        for z in (-.324, .324):
            base.lathe(COAT, (x, .175, z), "y", 6, [(-.04, .038, .8), (.014, .038, .95), (.021, .029, 1)])
    base.build()

    cradle = Shells(yaw, BASIC_SCALE)
    cradle.lathe(FRAME, (0, 0, 0), "y", 16, [
        (-.035, .31, .78), (.032, .31, .94), (.056, .284, 1)], wear={1: .16})
    cradle.plate(COAT, (0, .105, -.018), (.49, .124, .4), .078, .016)
    for sign in (-1, 1):
        # Trunnions stay fixed while the receiver slides between the cheeks.
        x = sign*.247
        cradle.plate(COAT, (x, .259, 0), (.132, .383, .394), .067, .015, "x")
        cradle.plate(FRAME, (x, .28, -.007), (.148, .383, .291), .044, .01, "x")
        cradle.lathe(FRAME, (sign*.25, .34, 0), "x", 12, [
            (-.09, .106, .87), (-.079, .12, 1), (.079, .12, .88), (.09, .106, 1)],
            wear={0: .42, 2: .42})
        cradle.lathe(STEEL, (sign*.339, .34, 0), "x", 8, [
            (-.009, .065, .94), (.009, .065, 1)], wear={0: .65})
    cradle.build()

    barrel = Shells(gun, BASIC_SCALE)
    axis = (0, BORE_HEIGHT, 0)
    barrel.plate(COAT, (0, BORE_HEIGHT, -.006), (.34, .305, .48), .056, .017, "z")
    barrel.plate(FRAME, (0, .182, -.037), (.214, .036, .328), .047, .008)
    barrel.lathe(FRAME, axis, "z", 12, [
        (.225, .151, .76), (.284, .151, .96), (.30, .134, 1)], wear={1: .38})
    barrel.lathe(COAT, axis, "z", 12, [
        (.292, .134, .8), (.35, .145, 1), (.67, .102, .93), (.69, .095, 1)], wear={2: .38})
    barrel.lathe(STEEL, axis, "z", 12, [
        (.68, .084, .82), (.742, .084, 1), (.76, .064, .85), (.998, .064, .93)], wear={1: 1, 2: .34})
    barrel.lathe(FRAME, axis, "z", 12, [
        (.728, .101, .91), (.78, .101, 1), (.80, .082, .88)], wear={1: .65})
    # Return the inner wall to a closed end behind the lip.
    barrel.lathe(FRAME, axis, "z", 16, [
        (.91, .082, .8), (.934, .095, .94), (1.052, .095, .92),
        (MUZZLE_Z, .081, 1), (MUZZLE_Z, .058, .98), (1.015, .055, .48)], wear={2: .93, 3: .5})
    barrel.lathe(BLUE, axis, "z", 16, [
        (.951, .103, 1), (.993, .103, 1)])
    barrel.lathe(BLUE, axis, "z", 12, [
        (1.014, .049, 1), (1.019, .049, 1)])
    barrel.build()
    return root


def troop():
    root = link("Enemy_Basic_ROOT", location=(-4, 0, 3))
    body = Shells(root, TROOP_SCALE)
    body.plate(FRAME, (0, .521, 0), (.452, .182, .278), .065, .014)
    body.plate(COAT, (0, .689, -.012), (.555, .287, .391), .078, .019)
    body.plate(FRAME, (0, .69, .177), (.454, .224, .072), .042, .01, "z")
    chest = [(-.21, -.056), (-.114, -.11), (.114, -.11), (.21, -.056),
             (.21, .061), (.172, .099), (-.172, .099), (-.21, .061)]
    body.loft(COAT, (0, .699, 0), "z", [
        (.204, chest, .72), (.249, chest, 1),
        (.264, [(x*.93, y*.87) for x, y in chest], .94)], wear={1: .28})
    body.plate(FRAME, (0, .685, -.235), (.366, .313, .18), .043, .013)
    body.plate(FRAME, (0, .855, .019), (.254, .092, .23), .051, .009)
    body.plate(COAT, (0, .987, .014), (.372, .256, .327), .054, .016, wear=.32)
    # Armored surround folds back into the visor pocket.
    body.loft(GAP, (0, .986, 0), "z", [
        (.153, clipped(.35, .163, .034), .72),
        (.224, clipped(.35, .163, .034), .98),
        (.238, clipped(.329, .14, .029), 1),
        (.238, clipped(.293, .098, .02), .92),
        (.201, clipped(.285, .093, .018), .68)], wear={1: .87, 2: .18})
    body.loft(GREEN, (0, .992, 0), "z", [
        (.1955, clipped(.261, .060, .012), 1), (.1995, clipped(.269, .068, .014), 1),
        (.2185, clipped(.269, .068, .014), 1), (.2225, clipped(.261, .060, .012), 1)])
    for sign, side in [(-1, "L"), (1, "R")]:
        x = sign*.355
        body.plate(COAT, (x, .773, -.006), (.179, .24, .35), .041, .014)
        body.plate(FRAME, (x, .774, -.015), (.188, .255, .212), .034, .009)
        body.plate(FRAME, (x, .593, .011), (.134, .251, .196), .035, .012)
        body.plate(COAT, (x, .542, .048), (.152, .163, .216), .036, .01)
        pivot = link("Leg_" + side, root, (sign*.15, .43, 0))
        leg = Shells(pivot, TROOP_SCALE)
        leg.lathe(FRAME, (0, 0, 0), "x", 10, [
            (-.115, .087, .92), (-.097, .105, 1), (.097, .105, .85), (.115, .087, .94)])
        leg.plate(COAT, (0, -.114, 0), (.156, .158, .157), .03, .008)
        leg.plate(FRAME, (0, -.275, -.009), (.125, .235, .141), .022, .009)
        leg.plate(STEEL, (0, -.194, .095), (.151, .146, .08), .034, .012, "z", .009, wear=.96)
        leg.plate(COAT, (0, -.374, .036), (.207, .092, .308), .037, .014,
                  taper=.009, wear=.48)
        # The sole rolls on a circular arc about the hip. The heel and toe
        # curve up to clear the ground throughout the stride.
        tread = [(-.399, -.117), (-.449, -.117), (-.458, -.08),
                 (-HIP_TO_GROUND, 0), (-.458, .08), (-.436, .16),
                 (-.424, .19), (-.399, .176)]
        inset = [(y*.69 - .43*.31, z*.90) for y, z in tread]
        leg.loft(FRAME, (0, 0, 0), "x", [
            (-.106, inset, .82), (-.094, tread, .94),
            (.094, tread, .94), (.106, inset, .82)], wear={0: .5, 2: .5})
        leg.build()
    body.build()
    return root


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for name, params in FINISHES.items():
        finish(name, *params)
    finish(BLUE, (.043735, .223228, .921582), .15, .28, 2.2)
    finish(GREEN, (.015996, .558340, .111932), .15, .28, 2.2)


def studio(folder, tower, walker):
    for mat in bpy.data.materials:
        if mat.name in FINISHES:
            nodes, links = mat.node_tree.nodes, mat.node_tree.links
            base = nodes.get("Principled BSDF").inputs["Base Color"]
            tint = nodes.new("ShaderNodeVertexColor")
            tint.layer_name = "Finish"
            mix = nodes.new("ShaderNodeMixRGB")
            mix.blend_type = "MULTIPLY"
            mix.inputs[0].default_value = 1
            mix.inputs[1].default_value = base.default_value
            links.new(tint.outputs[0], mix.inputs[2])
            links.new(mix.outputs[0], base)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 960
    scene.render.resolution_y = 484
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new("Softbox")
    scene.world.color = (.094, .127, .175)
    for pos, watts, size in SOFTBOXES:
        light = bpy.data.lights.new("Panel", type="AREA")
        light.energy, light.size = watts, size
        panel = link("Panel", location=pos, data=light)
        panel.rotation_euler = (-panel.location).to_track_quat("-Z", "Y").to_euler()
    camera = bpy.data.cameras.new("Ortho")
    camera.type, camera.ortho_scale = "ORTHO", 3.28
    scene.camera = link("Studio", data=camera)
    for angle, pos in [("front", (0, 0, 5)), ("top", (0, 5, .001)), ("rear", (-3, 2, -5)), ("pair", PAIR_VIEW)]:
        view = xyz(*pos)
        rot = (-view).to_track_quat("-Z", "Y")
        scene.camera.location = view + xyz(0, .445, .19 if angle == "top" else 0)
        if angle == "pair":
            bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -.026))
            floor = bpy.context.object
            floor.data.materials.append(finish("Floor", (.062, .083, .114), 0, .88))
            label = finish("Lettering", (.63, .81, 1), 0, 1, 1.3)
            for title, x in [("01   /   BASIC TOWER", -.76), ("02   /   TROOP", .79)]:
                text = bpy.data.curves.new(title, "FONT")
                text.body, text.align_x, text.size = title, "CENTER", .048
                text.space_character = 1.28
                text.materials.append(label)
                caption = link(title, scene.camera, data=text)
                caption.location = (x, -.745, -1)
                caption.visible_shadow = False
        scene.camera.rotation_euler = rot.to_euler()
        for obj, x, scale in [(tower, -.76, BASIC_SCALE), (walker, .79, TROOP_SCALE)]:
            obj.location = rot @ xyz(x, 0, 0)
            obj.scale = (scale,)*3
        if angle == "pair":
            scene.render.image_settings.file_format = "JPEG"
            scene.render.image_settings.quality = 92
        suffix = ".jpg" if angle == "pair" else ".png"
        scene.render.filepath = str(folder / (angle + suffix))
        bpy.ops.render.render(write_still=True)


def restore_contacts(obj):
    # Decimation averages the contact points into the adjacent bevels.
    # Game (x, y, z) becomes Blender local (x, -z, y) on import.
    points = [v.co for v in obj.data.vertices]
    if obj.name == "Elevation_Graphite":
        lip = [p for p in points if -p.y > MUZZLE_Z - .008]
        # Keep the opening concentric with the outer rim. Preserve the
        # decimator's vertex count and angular spacing on each loop.
        inner, outer = [], []
        for p in lip:
            ring = inner if p.x**2 + (p.z-BORE_HEIGHT)**2 < .07**2 else outer
            ring.append(p)
        for loop in (inner, outer):
            assert len(loop) >= 3
            dx = (min(p.x for p in loop) + max(p.x for p in loop)) / 2
            dz = (min(p.z for p in loop) + max(p.z for p in loop)) / 2 - BORE_HEIGHT
            for p in loop:
                p.x -= dx
                p.z -= dz
                p.y = -MUZZLE_Z
    elif obj.name in ("Leg_L_Graphite", "Leg_R_Graphite"):
        # Restore the two points under the hip and keep the tread inside
        # the swing radius at all intermediate pitches.
        for side in (-1, 1):
            bottom = min((p for p in points if side*p.x > 0), key=lambda p: p.z)
            bottom.y, bottom.z = 0, -HIP_TO_GROUND
        for p in points:
            if p.z < -.40:
                p.z = max(p.z, -(HIP_TO_GROUND**2 - p.y**2)**.5)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(args) == 4 and args[0] == "bake":
        bake = runpy.run_path(str(ROOT / "scripts/blender-lodbake.py"))["bake"]
        bake(args[1], args[2], float(args[3]), refine=restore_contacts)
    elif args:
        setup()
        folder = Path(args[0]).resolve()
        folder.mkdir(parents=True, exist_ok=True)
        studio(folder, basic(), troop())
    else:
        for name, build in [("tower_basic", basic), ("troop", troop)]:
            setup()
            build()
            bpy.ops.export_scene.gltf(filepath=str(MODELS / (name + ".glb")),
                                      export_format="GLB", export_vertex_color="ACTIVE")
