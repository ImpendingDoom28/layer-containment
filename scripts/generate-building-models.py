#!/usr/bin/env python3
# Generates the three static building GLBs — `building_box.glb`,
# `building_cylinder.glb` and `building_rubble.glb` — the machined structures
# the level "buildings" render as (they used to be plain colored
# boxes/cylinders). The style is the shared game kit the towers, the base and
# the enemies already use: graphite machinery, machined edges, near-black
# primary armor, and one dim green energy accent (deliberately well below the
# player base's health core, so the buildings read as background scenery).
#
# All three models share one authoring space: glTF Y-up, 1 unit = 1 grid cell,
# footprint 0.9 x 0.9, grounded at y = 0 and centered on x/z — the same rest
# transform the rubble props and the base use, so the renderer places them
# as-is (no fit math). The box is 1.0 tall, the cylinder 0.8 and the rubble
# 0.5 at authoring; the app scales each by its building height (so a building
# reads as a structure of the right height at any configured dimension).
#
# Each GLB holds a single static mesh (one primitive per material) under a
# named root node — `Building_Box_ROOT` / `Building_Cylinder_ROOT` /
# `Building_Rubble_ROOT`, the exact names the app's `Building` renderer
# extracts (see `BUILDING_MODELS` in `src/render/assets/models.ts`).
#
# The GLBs are assembled byte-by-byte in pure Python (math + struct),
# re-parsed in-place as a self-check — the same pipeline as
# `generate-corrupter-model.py` / `generate-phantom-model.py`.
#
# Run from the repo root: `python3 scripts/generate-building-models.py`.
# The outputs are committed; re-run only to regenerate them.
import json
import math
import struct
from pathlib import Path

MODEL_DIR = Path(__file__).resolve().parent.parent / "public" / "assets" / "models"

def sub(a, b): return [a[k]-b[k] for k in range(3)]
def cross(a, b): return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
def dot(a, b): return sum(a[k]*b[k] for k in range(3))
def norm(a):
    l = math.sqrt(dot(a, a)); return [c/l for c in a]

# ---- kit materials (the same PBR parameters the tower kit GLBs ship) ----
MATS = [
    # 0 graphite machinery
    {"name": "KIT \u2022 Graphite machinery",
     "pbrMetallicRoughness": {"baseColorFactor": [0.035, 0.043, 0.047, 1],
                              "metallicFactor": 0.72, "roughnessFactor": 0.38},
     "doubleSided": True},
    # 1 machined edges
    {"name": "KIT \u2022 Machined edges",
     "pbrMetallicRoughness": {"baseColorFactor": [0.23, 0.27, 0.28, 1],
                              "metallicFactor": 0.78, "roughnessFactor": 0.30},
     "doubleSided": True},
    # 2 near-black primary armor
    {"name": "KIT \u2022 #171717 primary armor",
     "pbrMetallicRoughness": {"baseColorFactor": [0.009, 0.009, 0.009, 1],
                              "metallicFactor": 0.12, "roughnessFactor": 0.70},
     "doubleSided": True},
    # 3 energy accent — dim on purpose: the buildings are background scenery,
    # so the glow sits far below the player base's health core (strength 2.0)
    # and only breathes gently (see the building idle rig in the app).
    {"name": "building \u2022 energy",
     "pbrMetallicRoughness": {"baseColorFactor": [0.034, 0.651, 0.319, 1],
                               "metallicFactor": 0.15, "roughnessFactor": 0.28},
     "emissiveFactor": [0.053, 1.0, 0.489],
     "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": 0.6}},
     "doubleSided": True},
]
MI = {m["name"]: i for i, m in enumerate(MATS)}
GRAPHITE, EDGES, ARMOR, ENERGY = (m["name"] for m in MATS)

PARTS = {}  # node -> material -> list of (verts, face normal)

def add_face(node, mat, verts, cen):
    n = cross(sub(verts[1], verts[0]), sub(verts[2], verts[0]))
    fc = [sum(v[k] for v in verts)/len(verts) for k in range(3)]
    if dot(n, sub(fc, cen)) < 0:
        verts = list(reversed(verts)); n = [-c for c in n]
    PARTS.setdefault(node, {}).setdefault(mat, []).append((verts, norm(n)))

def box(node, mat, x0, x1, y0, y1, z0, z1):
    cen = [(x0+x1)/2, (y0+y1)/2, (z0+z1)/2]
    bot = [(x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1)]
    top = [(x0,y1,z0),(x1,y1,z0),(x1,y1,z1),(x0,y1,z1)]
    add_face(node, mat, list(reversed(bot)), cen); add_face(node, mat, list(top), cen)
    for i in range(4):
        j = (i+1) % 4
        add_face(node, mat, [bot[i], bot[j], top[j], top[i]], cen)

def frustum(node, mat, hw0, hw1, y0, y1, seg=4):
    """A square frustum: half-width hw0 at y0 narrowing to hw1 at y1, centered x/z."""
    bot = [( hw0,y0, hw0),(-hw0,y0, hw0),(-hw0,y0,-hw0),( hw0,y0,-hw0)]
    top = [( hw1,y1, hw1),(-hw1,y1, hw1),(-hw1,y1,-hw1),( hw1,y1,-hw1)]
    cen = [0, (y0+y1)/2, 0]
    add_face(node, mat, list(reversed(bot)), cen); add_face(node, mat, list(top), cen)
    for i in range(4):
        j = (i+1) % 4
        add_face(node, mat, [bot[i], bot[j], top[j], top[i]], cen)

def pyramid(node, mat, hw0, y0, y1):
    """A square pyramid: half-width hw0 base at y0, apex at (0, y1, 0)."""
    bot = [( hw0,y0, hw0),(-hw0,y0, hw0),(-hw0,y0,-hw0),( hw0,y0,-hw0)]
    apex = [0, y1, 0]
    cen = [0, (y0+y1)/2, 0]
    add_face(node, mat, list(reversed(bot)), cen)
    for i in range(4):
        j = (i+1) % 4
        add_face(node, mat, [bot[i], bot[j], apex], cen)

def tube(node, mat, r0, r1, y0, y1, seg=16):
    """A cylinder/cone frustum along +Y (r0 bottom, r1 top), centered x/z."""
    bot = [(r0*math.cos(2*math.pi*i/seg), y0, r0*math.sin(2*math.pi*i/seg)) for i in range(seg)]
    top = [(r1*math.cos(2*math.pi*i/seg), y1, r1*math.sin(2*math.pi*i/seg)) for i in range(seg)]
    cen = [0, (y0+y1)/2, 0]
    add_face(node, mat, list(reversed(bot)), cen); add_face(node, mat, list(top), cen)
    for i in range(seg):
        j = (i+1) % seg
        add_face(node, mat, [bot[i], bot[j], top[j], top[i]], cen)

def quad(node, mat, p0, p1, p2, p3):
    """An arbitrary quad (fan-triangulated by add_face)."""
    cen = [sum(p[k] for p in (p0,p1,p2,p3))/4 for k in range(3)]
    add_face(node, mat, [p0, p1, p2, p3], cen)

def rot_box(node, mat, x0, x1, y0, y1, z0, z1, axis, angle, pivot=(0, 0, 0)):
    """An axis-aligned box rotated by `angle` radians around `axis`
    ('x' | 'y' | 'z') through `pivot` — the tilted, fallen slabs of the ruin."""
    ca, sa = math.cos(angle), math.sin(angle)
    def rot(p):
        x, y, z = p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]
        if axis == "x":
            y, z = y * ca - z * sa, y * sa + z * ca
        elif axis == "y":
            x, z = x * ca + z * sa, -x * sa + z * ca
        else:
            x, y = x * ca - y * sa, x * sa + y * ca
        return (x + pivot[0], y + pivot[1], z + pivot[2])
    bot = [rot(p) for p in [(x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1)]]
    top = [rot(p) for p in [(x0,y1,z0),(x1,y1,z0),(x1,y1,z1),(x0,y1,z1)]]
    cen = [sum(p[k] for p in bot + top) / 8 for k in range(3)]
    add_face(node, mat, list(reversed(bot)), cen); add_face(node, mat, list(top), cen)
    for i in range(4):
        j = (i + 1) % 4
        add_face(node, mat, [bot[i], bot[j], top[j], top[i]], cen)

# ============================================================================
# BOX building (authored 0.9 x 0.9 footprint, 1.0 tall, grounded at y = 0)
# ============================================================================
# Foundation plinth (graphite) with a machined trim ring, then the tapered
# armor shaft, a machined collar, a graphite machinery crown with an energy
# window strip, corner vents, and a small energy beacon on the roof.
box("foundation", GRAPHITE, -0.45, 0.45, 0.00, 0.12, -0.45, 0.45)
box("trim", EDGES, -0.465, 0.465, 0.12, 0.155, -0.465, 0.465)
frustum("shaft", ARMOR, 0.36, 0.315, 0.155, 0.72)
box("collar", EDGES, -0.345, 0.345, 0.72, 0.76, -0.345, 0.345)
box("crown", GRAPHITE, -0.30, 0.30, 0.76, 0.90, -0.30, 0.30)
# Energy window strip on each of the four crown faces.
for s in (1, -1):
    box("windows", ENERGY, -0.16, 0.16, 0.80, 0.86, s*0.30, s*0.306)
    box("windows", ENERGY, s*0.30, s*0.306, 0.80, 0.86, -0.16, 0.16)
# Corner vents: a small graphite block + an energy slit on each corner.
for sx in (1, -1):
    for sz in (1, -1):
        box("vents", GRAPHITE, sx*0.315-0.045, sx*0.315+0.045, 0.76, 0.84, sz*0.315-0.045, sz*0.315+0.045)
        box("vent_lights", ENERGY, sx*0.315-0.02, sx*0.315+0.02, 0.775, 0.825, sz*0.362, sz*0.366)
        box("vent_lights", ENERGY, sx*0.362, sx*0.366, 0.775, 0.825, sz*0.315-0.02, sz*0.315+0.02)
# Roof beacon: a machined base + an energy crystal.
tube("beacon", EDGES, 0.07, 0.07, 0.90, 0.93, seg=8)
pyramid("beacon_crystal", ENERGY, 0.05, 0.93, 1.0)

# The models share node names (`foundation`, `trim`, `collar`, `beacon`,
# `beacon_crystal`), so each block snapshots its parts into its own dict
# before the next block appends to a fresh one — otherwise `assemble` would
# read the union of every model's faces for the shared keys.
BOX_PARTS = PARTS
PARTS = {}

# ============================================================================
# CYLINDER building (authored 0.9 footprint, 0.8 tall, grounded at y = 0)
# ============================================================================
# A silo: foundation plinth, a tapered graphite drum with two machined bands,
# a vertical energy window strip on the front (+Z), a machined cap collar and
# cap, and a small energy beacon on top.
tube("foundation", GRAPHITE, 0.45, 0.45, 0.00, 0.12)
tube("trim", EDGES, 0.465, 0.465, 0.12, 0.155)
tube("drum", ARMOR, 0.36, 0.315, 0.155, 0.66)
tube("band_lo", EDGES, 0.352, 0.352, 0.30, 0.34)
tube("band_hi", EDGES, 0.335, 0.335, 0.52, 0.56)
# Energy window strip on the drum front (+Z): a thin plate hugging the taper.
quad("window", ENERGY,
     (-0.045, 0.24, 0.352), (0.045, 0.24, 0.352),
     (0.040, 0.58, 0.318), (-0.040, 0.58, 0.318))
tube("collar", EDGES, 0.335, 0.335, 0.66, 0.70)
tube("cap", GRAPHITE, 0.30, 0.26, 0.70, 0.76)
tube("beacon", EDGES, 0.06, 0.06, 0.76, 0.785, seg=8)
pyramid("beacon_crystal", ENERGY, 0.045, 0.785, 0.8)

CYL_PARTS = PARTS
PARTS = {}

# ============================================================================
# RUBBLE building (authored 0.9 footprint, ~0.5 tall, grounded at y = 0)
# ============================================================================
# A collapsed ruin: a broken foundation slab with a gap, two tilted wall
# fragments leaning into the breach, a drum knocked on its side beside the
# breach, a few scattered machined chunks, and a small energy crystal leaking
# from the crack. The quietest of the three — low, broken, and mostly unlit
# machinery.
box("slab", GRAPHITE, -0.45, -0.06, 0.00, 0.10, -0.45, 0.45)
box("slab", GRAPHITE, 0.10, 0.45, 0.00, 0.10, -0.45, 0.45)
# Tilted wall fragments: armor slabs leaning into the breach from two sides.
rot_box("wall_a", ARMOR, -0.34, -0.16, 0.10, 0.46, -0.30, 0.30,
        "z", -0.30, pivot=(-0.25, 0.10, 0))
rot_box("wall_b", ARMOR, 0.14, 0.32, 0.10, 0.40, -0.26, 0.26,
        "x", 0.34, pivot=(0.23, 0.10, 0))
# Scattered machined chunks around the base.
box("chunks", EDGES, -0.42, -0.30, 0.00, 0.06, 0.30, 0.42)
box("chunks", EDGES, 0.34, 0.44, 0.00, 0.05, -0.40, -0.32)
box("chunks", EDGES, 0.02, 0.10, 0.10, 0.16, -0.42, -0.34)
# Energy leak: a small crystal in the breach between the slabs.
pyramid("leak", ENERGY, 0.035, 0.10, 0.17)

# ============================================================================
# GLB assembly
# ============================================================================
bin_data = bytearray(); bufferViews = []; accessors = []
pos_accessors = set()

def accessor(vals, is_pos=False):
    off = len(bin_data)
    raw = struct.pack("<%df" % (len(vals)*3), *[c for v in vals for c in v])
    bin_data.extend(raw)
    bufferViews.append({"buffer": 0, "byteOffset": off, "byteLength": len(raw), "target": 34962})
    accessors.append({"bufferView": len(bufferViews)-1, "componentType": 5126, "count": len(vals), "type": "VEC3",
        "min": [min(v[k] for v in vals) for k in range(3)],
        "max": [max(v[k] for v in vals) for k in range(3)]})
    idx = len(accessors) - 1
    if is_pos: pos_accessors.add(idx)
    return idx

PARTS_ALL = {}

def build_glb(root_name, out_name, nodes_order):
    """Assemble one GLB: a single mesh (one primitive per material) under the
    named root node. `nodes_order` fixes the primitive order within the mesh."""
    prims = []
    tri_total = 0
    for mat in nodes_order:
        P, Nn = [], []
        for verts, n in PARTS_ALL.get(mat, []):
            for i in range(1, len(verts)-1):
                for v in (verts[0], verts[i], verts[i+1]):
                    P.append(v); Nn.append(n)
        tri_total += len(P)//3
        pa = accessor(P, is_pos=True)
        prims.append({"attributes": {"POSITION": pa, "NORMAL": accessor(Nn)},
                      "material": MI[mat], "mode": 4})
    mesh = {"name": out_name.replace(".glb", "") + "_mesh", "primitives": prims}
    node = {"name": root_name, "mesh": 0, "extras": {
        "type_id": out_name.replace(".glb", ""), "category": "BUILDING",
        "units": "meters", "grounded": True, "surface_rest": "flat_bottom_z0"}}
    gltf = {"asset": {"version": "2.0", "generator": "Layer Containment procedural pipeline"},
            "scene": 0, "scenes": [{"name": out_name.replace(".glb", ""), "nodes": [0]}],
            "nodes": [node], "meshes": [mesh], "materials": MATS,
            "accessors": accessors, "bufferViews": bufferViews,
            "buffers": [{"byteLength": len(bin_data)}],
            "extensionsUsed": ["KHR_materials_emissive_strength"]}
    jb = json.dumps(gltf, separators=(",", ":")).encode(); jb += b" "*((4-len(jb)%4)%4)
    bb = bytes(bin_data) + b"\x00"*((4-len(bin_data)%4)%4)
    glb = struct.pack("<III", 0x46546C67, 2, 12+8+len(jb)+8+len(bb))
    glb += struct.pack("<II", len(jb), 0x4E4F534A) + jb
    glb += struct.pack("<II", len(bb), 0x004E4942) + bb
    return glb, tri_total

# Each model is assembled from its own parts dict (the models share node
# names, so they must not share a dict). The accessor/buffer state is shared
# and must be fresh per file — rebuild it per model instead.
def assemble(root_name, out_name, part_nodes, parts):
    global bin_data, bufferViews, accessors, pos_accessors
    bin_data = bytearray(); bufferViews = []; accessors = []; pos_accessors = set()
    PARTS_ALL.clear()
    for node_name in part_nodes:
        for mat, faces in parts[node_name].items():
            PARTS_ALL.setdefault(mat, []).extend(faces)
    order = [GRAPHITE, EDGES, ARMOR, ENERGY]
    glb, tri_total = build_glb(root_name, out_name, order)

    out_path = MODEL_DIR / out_name
    out_path.write_bytes(glb)

    # ---- self-validate by re-parsing the written file ----
    d = out_path.read_bytes()
    magic, ver, total = struct.unpack_from("<III", d, 0)
    assert magic == 0x46546C67 and ver == 2 and total == len(d)
    jl, jt = struct.unpack_from("<II", d, 12); assert jt == 0x4E4F534A
    g = json.loads(d[20:20+jl])
    bl, bt = struct.unpack_from("<II", d, 20+jl); assert bt == 0x004E4942
    buf = d[28+jl:28+jl+bl]; assert len(buf) == g["buffers"][0]["byteLength"]
    for a in g["accessors"]:
        bv = g["bufferViews"][a["bufferView"]]
        assert bv["byteOffset"]+bv["byteLength"] <= len(buf) and a["count"]*12 == bv["byteLength"]
        vals = struct.unpack_from("<%df" % (a["count"]*3), buf, bv["byteOffset"])
        assert all(math.isfinite(v) for v in vals)
        for k in range(3):
            col = vals[k::3]
            assert abs(min(col)-a["min"][k]) < 1e-6 and abs(max(col)-a["max"][k]) < 1e-6
    for n in g["nodes"]:
        if "mesh" in n: assert 0 <= n["mesh"] < len(g["meshes"])
    for m in g["meshes"]:
        for p in m["primitives"]: assert 0 <= p["material"] < len(g["materials"])
    by_name = {n["name"]: i for i, n in enumerate(g["nodes"])}
    assert root_name in by_name, "root node missing"

    # Whole-model bounds (the renderer scales by the building height) —
    # POSITION accessors only (normals are unit vectors and would inflate it).
    mn = [math.inf]*3; mx = [-math.inf]*3
    for m in g["meshes"]:
        for p in m["primitives"]:
            a = g["accessors"][p["attributes"]["POSITION"]]
            for k in range(3):
                mn[k] = min(mn[k], a["min"][k]); mx[k] = max(mx[k], a["max"][k])
    span = [mx[k]-mn[k] for k in range(3)]
    print(f"{out_name} OK — {len(d)} bytes | {tri_total} tris | "
          f"span {span[0]:.2f} x {span[1]:.2f} x {span[2]:.2f} | "
          f"root: {root_name}")

BOX_NODES = ["foundation", "trim", "shaft", "collar", "crown", "windows",
             "vents", "vent_lights", "beacon", "beacon_crystal"]
CYL_NODES = ["foundation", "trim", "drum", "band_lo", "band_hi", "window",
             "collar", "cap", "beacon", "beacon_crystal"]
RUBBLE_NODES = ["slab", "wall_a", "wall_b", "chunks", "leak"]

assemble("Building_Box_ROOT", "building_box.glb", BOX_NODES, BOX_PARTS)
assemble("Building_Cylinder_ROOT", "building_cylinder.glb", CYL_NODES, CYL_PARTS)
assemble("Building_Rubble_ROOT", "building_rubble.glb", RUBBLE_NODES, PARTS)
