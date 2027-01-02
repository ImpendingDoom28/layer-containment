"""Author the three weapon towers in Blender's headless mode."""

from math import copysign, cos, pi, radians, sin
import runpy
import sys
from pathlib import Path

import bpy
from mathutils import Matrix

sys.dont_write_bytecode = True
SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS))
from model_kit import COAT, FINISHES, FRAME, GAP, STEEL, Shells, clipped, finish, link, xyz

ORANGE = "sniper_tower • energy"
CYAN = "laser • energy"
LASER_FOCUS = "laser • focusing lens"
RED = "aoe • energy"
FINISH_NAMES = {
    COAT: "KIT • #171717 primary armor",
    FRAME: "KIT • Graphite machinery",
    STEEL: "KIT • Machined edges",
    GAP: "KIT • Deep recess",
}
SNIPER_BORE_Y = .56
SNIPER_TIP = 1.05
SNIPER_JAW_X = .073
LASER_TIP = 1.1725
LASER_AXIS = .0861  # 0.3761 from Azimuth002, 0.29 from Azimuth002 to Elevation002.
LAUNCH_Y = .50  # Rack-local launch face before the canisters are inclined.
RACK_ANGLE = radians(48)
RACK_HINGE = (0, .13, .015)
WELLS = [(x, z) for z in (-.16, .19) for x in (-.22, .22)]


def group(name, parent=None, location=(0, 0, 0), original=None):
    node = link(name, parent, location)
    if original:
        node["name"] = original
    return node


def chassis(node, scale, names=()):
    base = Shells(node, scale)
    span = .9 / scale

    def section(y, width, cut, tint):
        return y * span, clipped(width * span, width * span, cut * span), tint

    base.loft(COAT, (0, 0, 0), "y", [
        section(0, .95, .102, .70), section(.023, 1, .114, .97),
        section(.107, 1, .114, .97), section(.13, .95, .102, .92),
    ], wear={2: .36})
    base.plate(FRAME, (0, .145*span, 0), (.865*span, .061*span, .865*span),
               .128*span, .012*span, wear=.42)
    base.lathe(COAT, (0, 0, 0), "y", 12, [
        (.17*span, .396*span, .78), (.24*span, .396*span, .96), (.27*span, .355*span, 1),
    ])
    # Stationary bearing. Its crown reaches under the yaw collar even as idle bobs.
    base.lathe(FRAME, (0, 0, 0), "y", 16, [
        (.26*span, .304*span, .71), (.286*span, .312*span, .88),
        (.303*span, .276*span, .82), (.329, .276*span, .97),
        (.35, .252*span, .88),
    ], wear={1: .54, 3: .35})
    for x, z in ((x, z) for x in (-.324, .324) for z in (-.324, .324)):
        base.lathe(FRAME, (x*span, .175*span, z*span), "y", 6, [
            (-.013, .031*span, .72), (.012, .031*span, .96), (.020, .023*span, 1),
        ], wear={1: .56})
    build_shells(base, names)


def build_shells(shells, names=()):
    shells.build()
    for finish_name, node_name in names:
        node = bpy.data.objects[shells.parent.name + "_" + finish_name]
        node.name = node_name
        node["name"] = node_name


def sniper():
    scale = .9 / .92
    root = group("Tower_Sniper_ROOT")
    root["up"], root["forward"], root["gridCell"] = "+Y", "+Z", 1.
    pivot = group("Azimuth", root)
    gun = group("Elevation", pivot, (0, SNIPER_BORE_Y, 0))
    chassis(group("Chassis_Geometry", root), scale)
    cradle = Shells(group("Azimuth_Geometry", pivot), scale)
    cradle.lathe(FRAME, (0, 0, 0), "y", 12, [
        (.336, .27, .76), (.363, .27, .95), (.398, .24, .94),
    ], wear={1: .58})
    cradle.plate(COAT, (0, .390, -.022), (.386, .096, .510), .061, .015)
    for side in (-1, 1):
        # Sweep up to the tall rear of the receiver from the low front
        # mount. The cheek stays fixed while the whole rifle slides.
        profile = [
            (.390, .187), (.424, .241), (.503, .153), (.599, -.339),
            (.583, -.407), (.544, -.358), (.410, -.121), (.380, .050),
        ]
        inset = [(.475 + (y - .475)*.88, z*.94) for y, z in profile]
        cradle.loft(COAT, (side*.147, 0, 0), "x", [
            (-.050, inset, .80), (-.040, profile, .93),
            (.040, profile, .95), (.050, inset, .88),
        ], wear={0: .32, 2: .43})
        guide = [
            (.477, .143), (.503, .146), (.539, .058), (.592, -.295),
            (.578, -.328), (.548, -.292), (.501, .044), (.480, .090),
        ]
        inset_guide = [(.527 + (y - .527)*.82, z*.93) for y, z in guide]
        cradle.loft(FRAME, (side*.184, 0, 0), "x", [
            (-.027, inset_guide, .73), (0, guide, .97),
            (.025, inset_guide, .88),
        ], wear={0: .45, 1: .48})
        cradle.lathe(FRAME, (side*.109, .462, 0), "z", 8, [
            (-.358, .035, .90), (-.329, .052, .94), (-.160, .052, .88),
            (-.123, .035, .75), (-.035, .035, .88),
        ], wear={0: .46, 2: .64})
    cradle.build()

    rail = Shells(group("Elevation_Geometry", gun), scale)
    # The jacket adds length and mass behind the pivot. Its roof flows
    # into the narrower twin rails instead of ending in a separate block.
    rail.loft(COAT, (0, 0, 0), "z", [
        (z, [(x, y + lift) for x, y in clipped(w, h, cut)], tint)
        for z, w, h, cut, lift, tint in [
            (-.284, .213, .118, .031, .069, .78),
            (-.251, .281, .181, .050, .059, .98),
            (-.085, .290, .193, .049, .049, .94),
            (.155, .260, .180, .037, .036, .95),
            (.342, .218, .125, .026, .014, .96),
            (.384, .203, .101, .021, .006, .86),
        ]
    ], wear={0: .52, 3: .36, 4: .40})
    rail.loft(FRAME, (0, 0, 0), "z", [
        (z, [(x, y + lift) for x, y in clipped(w, h, cut)], tint)
        for z, w, h, cut, lift, tint in [
            (-.268, .181, .074, .019, .014, .74),
            (-.235, .237, .111, .026, -.016, .94),
            (.017, .218, .108, .023, -.049, .90),
            (.255, .181, .065, .016, -.046, .90),
        ]
    ], wear={0: .33, 2: .40})
    for side in (-1, 1):
        center = (side*SNIPER_JAW_X, 0, 0)
        rail.loft(COAT, center, "z", [
            (z, clipped(w, h, cut), tint) for z, w, h, cut, tint in [
                (.102, .102, .141, .024, .82), (.194, .119, .153, .025, .96),
                (.385, .106, .111, .018, .94), (.502, .086, .095, .016, .94),
                (.822, .079, .090, .015, .92), (.947, .071, .083, .014, .83),
            ]
        ], wear={1: .28, 2: .38, 4: .29})
        rail.plate(FRAME, (side*.102, -.019, .558),
                   (.041, .063, .544), .013, .005, "z", taper=.004, wear=.54)
        rail.loft(STEEL, center, "z", [
            (z, clipped(w, h, cut), tint) for z, w, h, cut, tint in [
                (.893, .070, .083, .014, .75), (.928, .092, .105, .017, .95),
                (1.014, .089, .101, .016, .89), (SNIPER_TIP, .070, .081, .014, 1),
            ]
        ], wear={0: .51, 2: .59})
    # Below the sight line, so the last section still reads as an open fork.
    rail.plate(FRAME, (0, -.060, .544), (.081, .041, .754), .017, .008)
    rail.plate(ORANGE, (0, -.030, .624), (.041, .030, .585), .012, .005)
    rail.build()


def laser():
    finish(LASER_FOCUS, (.023, .59, .77), .17, .29, .58)
    scale = .9
    scene_root = group("Node_0")
    root = group("Tower_Laser_ROOT", scene_root, (-3, 0, -.3), "Tower_Laser_ROOT")
    add_tower_metadata(root, "laser", "#00ffff")
    pivot = group("Azimuth002", root, (0, .38, 0), "Azimuth.002")
    gun = group("Elevation002", pivot, (0, .29, 0), "Elevation.002")
    chassis(group("Chassis_Geometry005", root, original="Chassis_Geometry.005"),
            scale, [(COAT, "Cube048"), (FRAME, "Cube048_1")])

    saddle = Shells(group("Azimuth002_Geometry", pivot, original="Azimuth.002_Geometry"), scale)
    saddle.lathe(FRAME, (0, 0, 0), "y", 16, [
        (-.05, .268, .77), (-.02, .291, 1), (.04, .285, .91), (.078, .246, .86),
    ], wear={0: .5})
    saddle.plate(COAT, (0, .102, -.035), (.49, .165, .457), .078, .015)
    for side in (-1, 1):
        saddle.plate(COAT, (side*.245, .247, -.032), (.119, .299, .393), .082, .014, "x")
        saddle.lathe(FRAME, (side*.258, .286, 0), "x", 12, [
            (-.066, .094, .82), (-.044, .12, 1), (.044, .12, .94), (.066, .094, 1),
        ], wear={0: .64, 2: .64})
    build_shells(saddle, [(COAT, "Cube052"), (FRAME, "Cube052_1")])

    opt = Shells(group("Elevation002_Geometry", gun, original="Elevation.002_Geometry"), scale)
    axis = (0, LASER_AXIS, 0)
    # Rear radiator gets a tall back and falls away toward the focus stage.
    for side in (-1, 1):
        opt.loft(COAT, (side*.201, .078, 0), "z", [
            (z, [(x, y+shift) for x, y in clipped(w, h, cut)], tint)
            for z, w, h, cut, shift, tint in [
                (-.326, .174, .228, .030, .038, .82),
                (-.276, .253, .338, .039, .033, .96),
                (-.158, .253, .338, .039, .033, .90),
                (.188, .182, .216, .027, -.011, .96),
                (.231, .148, .144, .025, -.028, 1),
            ]
        ], wear={0: .28, 3: .43})
        for z, extension in [(-.255, .115), (-.151, .141), (-.045, .127), (.061, .105)]:
            opt.plate(FRAME, (side*(.265+extension/2), .163-z*.18, z),
                      (extension, .151, .065), .020, .010, "x", taper=.004, wear=.56)
    # Recess the lens into the rear socket and leave windows between
    # the four braces. Both ends of each brace seat inside a collar.
    opt.lathe(COAT, axis, "z", 16, [
        (-.221, .114, .78), (-.176, .145, .95), (.179, .145, .91),
        (.240, .181, 1), (.294, .181, .93), (.308, .153, 1),
        (.308, .132, .80), (.257, .117, .58),
    ], wear={2: .37, 4: .48})
    opt.lathe(CYAN, axis, "z", 12, [(.185, .158, 1), (.209, .158, 1)])
    for i in range(4):
        angle = pi*(i+.5)/2
        c, d = cos(angle), sin(angle)
        opt.loft(FRAME, axis, "z", [
            (z, [(c*r-d*t, d*r+c*t) for r, t in [
                (inner, -width), (outer, -width), (outer, width), (inner, width),
            ]], tint)
            for z, inner, outer, width, tint in [
                (.252, .150, .166, .027, .79), (.329, .159, .182, .023, .94),
                (.629, .158, .180, .024, .88), (.724, .145, .163, .029, .97),
            ]
        ], wear={0: .33, 1: .21, 2: .39})
    opt.lathe(FRAME, axis, "z", 12, [
        (.674, .130, .82), (.717, .156, .97), (.795, .134, .92),
        (.919, .113, .92), (.919, .082, .73), (.674, .081, .62),
    ], wear={0: .54, 2: .39}, closed_profile=True)
    opt.lathe(COAT, axis, "z", 12, [
        (.888, .113, .80), (.943, .154, .96), (1.046, .154, .94),
        (1.093, .143, 1), (1.093, .087, .68), (.888, .079, .63),
    ], wear={0: .37, 2: .46}, closed_profile=True)
    opt.lathe(STEEL, axis, "z", 20, [
        (1.055, .138, .80), (1.084, .157, 1), (1.150, .157, .94),
        (LASER_TIP, .146, 1), (LASER_TIP, .107, .92), (1.055, .086, .64),
    ], wear={0: .55, 2: .65, 3: .34}, closed_profile=True)
    # Eight guides are keyed into the socket and the muzzle collar.
    # Their raised centers leave open slots around the optic.
    for i in range(8):
        angle = 2*pi*(i+.5)/8
        c, d = cos(angle), sin(angle)

        def guide(inner, outer, half_width):
            return [(c*r-d*t, d*r+c*t) for r, t in [
                (inner, -half_width), (outer, -half_width),
                (outer, half_width), (inner, half_width),
            ]]

        opt.loft(FRAME, axis, "z", [
            (.731, guide(.120, .149, .014), .79),
            (.821, guide(.113, .154, .018), .96),
            (1.036, guide(.141, .174, .020), .94),
            (1.151, guide(.140, .152, .014), .88),
        ], wear={0: .29, 1: .30, 2: .39})
    build_shells(opt, [(CYAN, "Cylinder031"), (FRAME, "Cylinder031_1")])

    spin = group("Laser_CoreLens", opt.parent, (0, LASER_AXIS, .393))
    lens = Shells(spin, scale)
    # Three lobes make angular motion visible through the chamber windows.
    outline = [(cos(pi*i/6)*(1 + .16*cos(pi*i/2)),
                sin(pi*i/6)*(1 + .16*cos(pi*i/2))) for i in range(12)]
    lens.loft(LASER_FOCUS, (0, 0, 0), "z", [
        (z, [(x*r, y*r) for x, y in outline], 1)
        for z, r in [(-.093, .071), (-.054, .112), (.060, .112), (.109, .082), (.120, .056)]
    ])
    for i in range(3):
        angle = 2*pi*i/3
        c, d = cos(angle), sin(angle)
        lens.loft(STEEL, (0, 0, 0), "z", [
            (z, [(c*r-d*t, d*r+c*t) for r, t in [
                (inner, -width), (outer, -width), (outer, width), (inner, width),
            ]], tint)
            for z, inner, outer, width, tint in [
                (-.067, .099, .122, .017, .85), (-.036, .111, .141, .024, 1),
                (.045, .099, .137, .024, .94), (.083, .080, .106, .016, .84),
            ]
        ], wear={0: .50, 2: .52})
    build_shells(lens, [(LASER_FOCUS, "Laser_FocusingGlass")])
    group("Laser_CoreEmitter", spin, (0, 0, .121))



def add_tower_metadata(root, type_id, color):
    root["type_id"] = type_id
    root["category"] = "TOWER"
    root["color_hex"] = color
    root["forward_axis_blender"] = "-Y"
    root["units"] = "meters"


def brl():
    scale = .75
    scene_root = group("Node_0")
    root = group("Tower_AOE_ROOT", scene_root, (0, 0, -3), "Tower_AOE_ROOT")
    add_tower_metadata(root, "aoe", "#ef4444")
    pivot = group("Azimuth001", root, (0, .38, 0), "Azimuth.001")
    rack = group("Elevation001", pivot, (0, .28, 0), "Elevation.001")
    chassis(group("Chassis_Geometry004", root, original="Chassis_Geometry.004"),
            scale, [(COAT, "Cube040_1"), (FRAME, "Cube040")])

    turntable = Shells(pivot, scale)
    turntable.lathe(FRAME, (0, 0, 0), "y", 16, [
        (-.05, .318, .77), (-.017, .343, 1), (.041, .343, .94),
        (.072, .305, .82), (.119, .291, .94),
    ], wear={0: .52, 2: .44})
    turntable.plate(FRAME, (0, .123, .014), (.70, .17, .63), .073, .018)
    for side in (-1, 1):
        brace = [
            (.162, -.29), (.198, -.305), (.433, -.079), (.442, -.027),
            (.397, .032), (.351, .022), (.165, -.139), (.141, -.181),
        ]
        turntable.loft(FRAME, (side*.303, 0, 0), "x", [
            (-.047, [(y*.96, z*.92) for y, z in brace], .78),
            (-.035, brace, 1), (.035, brace, .94),
            (.047, [(y*.96, z*.92) for y, z in brace], .85),
        ], wear={0: .55, 2: .55})
    build_shells(turntable, [(FRAME, "Azimuth001_Geometry")])
    bpy.data.objects["Azimuth001_Geometry"]["name"] = "Azimuth.001_Geometry"

    cells = Shells(group("Elevation001_Geometry", rack, original="Elevation.001_Geometry"), scale)
    cells.plate(FRAME, (0, -.095, .015), (.939, .124, .776), .104, .018, wear=.46)
    cells.plate(COAT, (0, -.008, .015), (.930, .079, .780), .081, .014)
    for side in (-1, 1):
        # The side bars and cheeks carry the rack load into the raised yoke.
        cells.plate(COAT, (side*.408, .011, .015), (.135, .176, .785), .046, .015, "x",
                    taper=.01, wear=.41)
        cells.plate(STEEL, (side*.451, .113, .015), (.046, .075, .709),
                    .027, .007, "x", wear=.53)
        cells.lathe(FRAME, (side*.39, .13, .015), "x", 10, [
            (-.062, .085, .83), (-.044, .108, .98), (.044, .108, .92), (.062, .085, 1),
        ], wear={0: .43, 2: .66})
    # Squared armor blends into a recessed circular throat. These are
    # separate shells with daylight between the four armored corners.
    unit = [(cos(pi*(i+.5)/7), sin(pi*(i+.5)/7)) for i in range(14)]

    def box(half_z, half_x):
        return [(half_z*copysign(abs(a)**.38, a), half_x*copysign(abs(b)**.38, b))
                for a, b in unit]

    def bore(radius):
        return [(a*radius, b*radius) for a, b in unit]

    for x, z in WELLS:
        center = (x, 0, z)
        cells.loft(GAP, center, "y", [
            (-.049, box(.135, .157), .73), (.015, box(.155, .180), .96),
            (.360, box(.155, .180), .94), (.454, box(.155, .180), .90),
            (LAUNCH_Y, box(.139, .160), 1), (LAUNCH_Y, bore(.112), .85),
            (.457, bore(.102), .70), (.256, bore(.099), .55),
        ], wear={0: .52, 3: .86, 4: .50})
        cells.lathe(RED, center, "y", 12, [
            (.259, .092, 1), (.393, .099, 1), (.393, .087, 1), (.270, .082, 1),
        ])
    for part in cells.parts.values():
        verts = part[0]
        for vertex in verts:
            vertex[:] = rack_transform(vertex, RACK_ANGLE)
    build_shells(cells, [(FRAME, "Cube047_1"), (GAP, "Cube047_2"),
                         (STEEL, "Cube047_3"), (RED, "Cube047_4")])


def rack_transform(point, angle):
    hinge = xyz(*RACK_HINGE)
    return hinge + Matrix.Rotation(angle, 3, "X") @ (point - hinge)


BUILDERS = {"tower_sniper": sniper, "tower_laser": laser, "tower_aoe": brl}


def generate(stem, output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for name, params in FINISHES.items():
        finish(name, *params)
    finish(ORANGE, (.976, .451, .086), .15, .28, 2.2)
    finish(CYAN, (0, 1, 1), .15, .28, 2.2)
    finish(RED, (.8631572, .05780543, .05780543), .15, .28, 2.2)
    BUILDERS[stem]()
    for old, name in FINISH_NAMES.items():
        bpy.data.materials[old].name = name
    for material in bpy.data.materials:
        # The original energy material names and idle breathing strength
        # survive every export. Solid finishes use the pilot's linear factors.
        material.use_backface_culling = material.name == ORANGE
    bpy.ops.export_scene.gltf(filepath=output, export_format="GLB",
                              export_extras=True, export_vertex_color="ACTIVE")


def centered_loop(points, lateral, vertical, x, y):
    assert len(points) >= 3, "Decimation collapsed a contact ring"
    dx = x - (min(p[lateral] for p in points) + max(p[lateral] for p in points))/2
    dy = y - (min(p[vertical] for p in points) + max(p[vertical] for p in points))/2
    for point in points:
        point[lateral] += dx
        point[vertical] += dy


def restore_contacts(obj, stem):
    # Blender imports game-space (x,y,z) as local (x,-z,y). Quadric
    # decimation can move extremal points into a bevel, changing the fit
    # or moving the shot off its rim. Keep these contact planes and centers.
    points = [v.co for v in obj.data.vertices]
    spans = {"tower_sniper": .92, "tower_laser": 1., "tower_aoe": 1.2}
    if obj.name in ("Chassis_Geometry_Coating", "Cube048", "Cube040_1"):
        span = spans[stem]
        foot = [p for p in points if p.z < .146*span]
        for axis in (0, 1):
            lo = min(p[axis] for p in foot)
            hi = max(p[axis] for p in foot)
            for p in foot:
                p[axis] = ((p[axis]-lo)/(hi-lo)-.5)*span
        bottom = min(p.z for p in foot)
        for p in foot:
            if p.z < bottom + .009*span:
                p.z = 0
    elif obj.name == "Elevation_Geometry_Steel":
        for side in (-1, 1):
            lip = [p for p in points if p.y < -SNIPER_TIP+.015 and side*p.x > 0]
            centered_loop(lip, 0, 2, side*SNIPER_JAW_X, 0)
            for p in lip:
                p.y = -SNIPER_TIP
    elif obj.name == "Elevation002_Geometry_Steel":
        lip = [p for p in points if p.y < -LASER_TIP+.011]
        for inner in (False, True):
            ring = [p for p in lip if (p.x**2+(p.z-LASER_AXIS)**2 < .126**2) == inner]
            centered_loop(ring, 0, 2, 0, LASER_AXIS)
            for p in ring:
                p.y = -LASER_TIP
    elif obj.name == "Cube047_2":
        local = [rack_transform(p, -RACK_ANGLE) for p in points]
        for x, z in WELLS:
            lip = [p for p in local if p.z > LAUNCH_Y-.011
                   and abs(p.x-x) < .22 and abs(p.y+z) < .175]
            for inner in (False, True):
                ring = [p for p in lip if ((p.x-x)**2+(p.y+z)**2 < .131**2) == inner]
                centered_loop(ring, 0, 1, x, -z)
                for p in ring:
                    p.z = LAUNCH_Y
        for point, rack_point in zip(points, local, strict=True):
            point[:] = rack_transform(rack_point, RACK_ANGLE)


if __name__ == "__main__":
    command, *args = sys.argv[sys.argv.index("--") + 1:]
    if command == "full":
        generate(*args)
    elif command == "bake":
        stem, source, output, ratio = args
        bake = runpy.run_path(str(SCRIPTS / "blender-lodbake.py"))["bake"]
        bake(source, output, float(ratio), refine=lambda obj: restore_contacts(obj, stem))
    else:
        raise ValueError(f"Unknown operation {command!r}")
