#!/usr/bin/env python3
# Generates `public/assets/models/tower_sniper.glb` — the Sniper tower's model:
# a long-range railgun turret. The silhouette reads "the tower that out-ranges
# everything": a compact armored chassis carrying a yaw turret whose barrel is
# the longest in the kit (a slim armored shroud around a glowing rail, tipped
# with an emissive muzzle brake).
#
# The style is the shared game kit the other towers already use: graphite
# machinery, machined edges, near-black primary armor, and one emissive energy
# accent (the tower's orange, matching `sniper.color` in `game.json` — the same
# convention as `basic_tower • energy` on the basic tower).
#
# The GLB is assembled byte-by-byte in pure Python (math + struct), re-parsed
# in-place as a self-check — the same pipeline as
# `generate-corrupter-model.py` / `generate-building-models.py`.
#
# The authoring space is the tower-kit convention (see `tower_basic.glb`):
# glTF Y-up, the chassis centered on x/z and grounded at y = 0, the turret
# resting at yaw 0 aiming along local +Z. The runtime rotates the `Azimuth`
# node toward the target (yaw) and reads `muzzle.muzzle` — the barrel tip in
# the turret's local rest frame — as the projectile's spawn point; the
# `Elevation` node carries the barrel for the recoil kick. Both names are
# runtime-critical (see `isRuntimeCriticalNode` in `src/render/graphics/lod.ts`), so the
# LOD bake must preserve them.
#
# The scene's root node is named `Tower_Sniper_ROOT` — the exact name the
# app's `ModelLoader` extracts from the GLB (the `model.node` in `game.json`).
#
# Run from the repo root: `python3 scripts/generate-sniper-tower-model.py`.
# The output is committed; re-run only to regenerate it.
import json
import math
import struct
from pathlib import Path

MODEL_DIR = Path(__file__).resolve().parent.parent / "public" / "assets" / "models"

PARTS = {}

def sub(a, b): return [a[k]-b[k] for k in range(3)]
def cross(a, b): return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
def dot(a, b): return sum(a[k]*b[k] for k in range(3))
def norm(a):
    l = math.sqrt(dot(a, a)); return [c/l for c in a]

def add_face(node, mat, verts, cen):
    n = cross(sub(verts[1], verts[0]), sub(verts[2], verts[0]))
    fc = [sum(v[k] for v in verts)/len(verts) for k in range(3)]
    if dot(n, sub(fc, cen)) < 0:
        verts = list(reversed(verts)); n = [-c for c in n]
    n = norm(n)
    PARTS.setdefault(node, {}).setdefault(mat, []).append((verts, n))

def subdivide(parts, cuts):
    """Split each polygon of `parts` into a `cuts` x `cuts` grid of smaller
    quads/tris (coplanar, same winding). Decimation collapses thin shells by
    area, so the source carries enough interior vertices that the collapse
    lands on the part instead of tearing a hole through it — the same reason
    the offline bakes weld first (`scripts/blender-lodbake.py`)."""
    out = []
    for verts, n in parts:
        m = len(verts)
        if m < 3:
            out.append((verts, n))
            continue
        if m == 3:
            a, b, c = verts
            p = lambda i, j: [
                a[k] + (b[k]-a[k])*(i/cuts) + (c[k]-a[k])*(j/cuts)
                for k in range(3)
            ]
            for i in range(cuts):
                for j in range(cuts - i):
                    out.append(([p(i, j), p(i+1, j), p(i, j+1)], n))
                    if i + j < cuts - 1:
                        out.append(([p(i+1, j), p(i+1, j+1), p(i, j+1)], n))
        else:
            q = lambda i, j: [
                verts[0][k]*(1-(i/cuts))*(1-(j/cuts))
                + verts[1][k]*(i/cuts)*(1-(j/cuts))
                + verts[2][k]*(i/cuts)*(j/cuts)
                + verts[3][k]*(1-(i/cuts))*(j/cuts)
                for k in range(3)
            ]
            for i in range(cuts):
                for j in range(cuts):
                    out.append(([q(i, j), q(i+1, j), q(i+1, j+1), q(i, j+1)], n))
    return out

def hexa(node, mat, bot, top, cuts=1):
    cen = [sum(p[k] for p in bot+top)/8 for k in range(3)]
    faces = [list(reversed(bot)), list(top)]
    for i in range(4):
        j = (i+1) % 4
        faces.append([bot[i], bot[j], top[j], top[i]])
    for f in faces:
        n = cross(sub(f[1], f[0]), sub(f[2], f[0]))
        fc = [sum(v[k] for v in f)/len(f) for k in range(3)]
        if dot(n, sub(fc, cen)) < 0:
            f = list(reversed(f)); n = [-c for c in n]
        for v, nn in subdivide([(f, norm(n))], cuts):
            PARTS.setdefault(node, {}).setdefault(mat, []).append((v, nn))

def box(node, mat, x0, x1, y0, y1, z0, z1, cuts=1):
    return hexa(node, mat,
        [(x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1)],
        [(x0,y1,z0),(x1,y1,z0),(x1,y1,z1),(x0,y1,z1)], cuts)

def cylinder_z(node, mat, cx, cy, r, z0, z1, segs):
    """A cylinder along +Z from z0 to z1, centered on (cx, cy) in the XY
    plane (the barrel convention: the bore points along local +Z)."""
    cen = (cx, cy, (z0+z1)/2)
    ring0, ring1 = [], []
    for i in range(segs):
        a = 2*math.pi*i/segs
        c0, s0 = cx + r*math.cos(a), cy + r*math.sin(a)
        ring0.append((c0, s0, z0))
        ring1.append((c0, s0, z1))
    for i in range(segs):
        j = (i+1) % segs
        add_face(node, mat, [ring0[i], ring0[j], ring1[j], ring1[i]], cen)
    add_face(node, mat, list(reversed(ring0)), cen)
    add_face(node, mat, list(ring1), cen)

def frustum_z(node, mat, x0b, x1b, y0b, y1b, z0, x0t, x1t, y0t, y1t, z1):
    """A tapered square prism along +Z: base square at z0, tip square at z1,
    centered on x/y."""
    bot = [(x0b,y0b,z0),(x1b,y0b,z0),(x1b,y1b,z0),(x0b,y1b,z0)]
    top = [(x0t,y0t,z1),(x1t,y0t,z1),(x1t,y1t,z1),(x0t,y1t,z1)]
    return hexa(node, mat, bot, top)

# ---- CHASSIS : the static base the turret rides on (grounded at y = 0) ----
# A two-step armored plinth, the same footprint language as the other towers'
# chassis (the laser's is a 1.0 x 1.0 x 0.305 slab + 0.83 graphite cap).
box("Chassis_Geometry", "armor", -0.46, 0.46, 0.0, 0.14, -0.46, 0.46)
box("Chassis_Geometry", "graphite", -0.38, 0.38, 0.14, 0.26, -0.38, 0.38)
# Four machined corner posts frame the plinth.
for sx in (1, -1):
    for sz in (1, -1):
        box("Chassis_Geometry", "machined",
            sx*0.30 - 0.05, sx*0.30 + 0.05, 0.26, 0.40,
            sz*0.30 - 0.05, sz*0.30 + 0.05, 2)
# An energy strip on the front face (the tower's orange accent, low on the
# chassis so the barrel stays the brightest thing).
box("Chassis_Geometry", "energy", -0.16, 0.16, 0.03, 0.11, 0.44, 0.47, 2)

# ---- TURRET : the yaw group (`Azimuth`), resting at yaw 0 aiming +Z ----
# A ring base + cradle the barrel pivots in. The runtime rotates this node's
# yaw toward the target; the idle rig bobs it and mirrors the pose across the
# LOD levels.
box("Azimuth_Geometry", "graphite", -0.24, 0.24, 0.26, 0.40, -0.24, 0.24)
box("Azimuth_Geometry", "machined", -0.20, 0.20, 0.40, 0.46, -0.20, 0.20)
# Two cradle cheeks the barrel shroud sits between.
for sx in (1, -1):
    box("Azimuth_Geometry", "armor",
        sx*0.13 - 0.035, sx*0.13 + 0.035, 0.46, 0.62, -0.14, 0.18, 2)

# ---- ELEVATION : the barrel group (`Elevation`), a child of the turret ----
# The long railgun barrel — the longest in the kit, read at a glance as
# "extreme range". An armored shroud (a tapered square prism) around a slim
# emissive rail, with a flared muzzle brake at the tip. The barrel's axis is
# local +Z at y = 0.56; the muzzle spec in `game.json` points at the brake's
# front face.
BARREL_Y = 0.56
# The shroud: a slim armored spine from the cradle (z -0.16) to the brake.
box("Elevation_Geometry", "armor", -0.085, 0.085,
    BARREL_Y - 0.085, BARREL_Y + 0.085, -0.16, 0.92, 2)
# The glowing rail: an emissive strip raised along the shroud's top face,
# visible from every angle (the kit's energy convention — the laser tower's
# glow is a protruding element, never a hidden interior one).
box("Elevation_Geometry", "energy", -0.028, 0.028,
    BARREL_Y + 0.085, BARREL_Y + 0.112, -0.10, 0.86, 2)
# Two reinforcing bands along the shroud (machined rings).
for zc in (0.06, 0.50):
    cylinder_z("Elevation_Geometry", "machined", 0, BARREL_Y, 0.115, zc, zc + 0.06, 12)
# The muzzle brake: a flared ring at the tip (the barrel's signature)…
cylinder_z("Elevation_Geometry", "machined", 0, BARREL_Y, 0.10, 0.92, 1.02, 12)
# …and the glowing muzzle disc at its front face — the projectile spawn
# point and the shot's visible origin.
cylinder_z("Elevation_Geometry", "energy", 0, BARREL_Y, 0.05, 1.02, 1.05, 12)

MATS = [
    {"name": "KIT \u2022 Graphite machinery",
     "pbrMetallicRoughness": {"baseColorFactor": [0.13, 0.145, 0.16, 1.0],
                              "metallicFactor": 0.72, "roughnessFactor": 0.38},
     "doubleSided": True},
    {"name": "KIT \u2022 Machined edges",
     "pbrMetallicRoughness": {"baseColorFactor": [0.23, 0.27, 0.28, 1.0],
                              "metallicFactor": 0.78, "roughnessFactor": 0.30},
     "doubleSided": True},
    {"name": "KIT \u2022 #171717 primary armor",
     "pbrMetallicRoughness": {"baseColorFactor": [0.055, 0.058, 0.065, 1.0],
                              "metallicFactor": 0.12, "roughnessFactor": 0.70},
     "doubleSided": True},
    # The tower's orange accent (sniper.color #f97316), the same emissive
    # convention as the other towers' energy materials.
    {"name": "sniper_tower • energy",
     "pbrMetallicRoughness": {"baseColorFactor": [0.976, 0.451, 0.086, 1.0],
                              "metallicFactor": 0.15, "roughnessFactor": 0.28},
     "emissiveFactor": [0.976, 0.451, 0.086],
     "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": 2.2}}},
]
MI = {m["name"]: i for i, m in enumerate(MATS)}

# The short keys the geometry calls use, mapped to the material names above.
MI = {
    "graphite": MI["KIT • Graphite machinery"],
    "machined": MI["KIT • Machined edges"],
    "armor": MI["KIT • #171717 primary armor"],
    "energy": MI["sniper_tower • energy"],
}

bin_data = bytearray(); bufferViews = []; accessors = []; meshes = []; nodes = []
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

tri_total = 0
for nm in ["Chassis_Geometry", "Azimuth_Geometry", "Elevation_Geometry"]:
    prims = []
    for mat in sorted(PARTS[nm], key=lambda m: MI[m]):
        P, Nn = [], []
        for verts, n in PARTS[nm][mat]:
            for i in range(1, len(verts)-1):
                for v in (verts[0], verts[i], verts[i+1]):
                    P.append(v); Nn.append(n)
        tri_total += len(P)//3
        pa = accessor(P, is_pos=True)
        prims.append({"attributes": {"POSITION": pa, "NORMAL": accessor(Nn)}, "material": MI[mat], "mode": 4})
    meshes.append({"name": nm+"_mesh", "primitives": prims})
    nodes.append({"name": nm, "mesh": len(meshes)-1})

# The turret hierarchy the runtime expects: `Azimuth` (the yaw group) holds
# `Elevation` (the barrel group); both are runtime-critical node names.
# Mesh nodes 0..2 are the chassis, turret ring and barrel geometry; the
# groups reference them by index.
nodes.append({"name": "Azimuth", "children": [1, 4]})
nodes.append({"name": "Elevation", "children": [2]})
# The scene root the app's `ModelLoader` extracts by name.
nodes.append({"name": "Tower_Sniper_ROOT", "children": [0, 3],
    "extras": {"up": "+Y", "forward": "+Z", "gridCell": 1.0}})

gltf = {"asset": {"version": "2.0", "generator": "Layer Containment procedural pipeline"},
        "scene": 0, "scenes": [{"name": "Sniper Tower", "nodes": [len(nodes)-1]}],
        "nodes": nodes, "meshes": meshes, "materials": MATS, "accessors": accessors, "bufferViews": bufferViews,
        "buffers": [{"byteLength": len(bin_data)}], "extensionsUsed": ["KHR_materials_emissive_strength"]}
jb = json.dumps(gltf, separators=(",", ":")).encode(); jb += b" "*((4-len(jb)%4)%4)
bb = bytes(bin_data) + b"\x00"*((4-len(bin_data)%4)%4)
glb = struct.pack("<III", 0x46546C67, 2, 12+8+len(jb)+8+len(bb))
glb += struct.pack("<II", len(jb), 0x4E4F534A) + jb
glb += struct.pack("<II", len(bb), 0x004E4942) + bb

# ---- write, then self-validate by re-parsing the written file ----
out_path = MODEL_DIR / "tower_sniper.glb"
out_path.write_bytes(glb)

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
    for c in n.get("children", []): assert 0 <= c < len(g["nodes"])
for m in g["meshes"]:
    for p in m["primitives"]: assert 0 <= p["material"] < len(g["materials"])

# The exact lookup the app's `ModelLoader` performs: extract the root node by
# name and make sure it carries the whole subtree.
by_name = {n["name"]: i for i, n in enumerate(g["nodes"])}
root_i = by_name["Tower_Sniper_ROOT"]
def collect(i, acc):
    for c in g["nodes"][i].get("children", []):
        acc.add(c); collect(c, acc)
subtree = set()
collect(root_i, subtree)
assert len(subtree) == len(g["nodes"]) - 1, "root must hold every part node"

# The runtime-critical node names the combat system and the LOD bake rely on.
for required in ("Azimuth", "Elevation", "Tower_Sniper_ROOT"):
    assert required in by_name, f"missing runtime-critical node {required}"
# The barrel group must be a child of the turret group (the recoil kick and
# the yaw mirror both walk this parent chain).
elev_i = by_name["Elevation"]
assert elev_i in g["nodes"][by_name["Azimuth"]]["children"], "Elevation must hang off Azimuth"

# Whole-model bounds (what `prepareTowerModel` fits to the tile) — POSITION
# accessors only (normals are unit vectors and would inflate the span).
mn = [math.inf]*3; mx = [-math.inf]*3
for i in pos_accessors:
    a = g["accessors"][i]
    for k in range(3):
        mn[k] = min(mn[k], a["min"][k]); mx[k] = max(mx[k], a["max"][k])
span = [mx[k]-mn[k] for k in range(3)]

print(f"tower_sniper.glb OK — {len(d)} bytes | {tri_total} tris | "
      f"span {span[0]:.2f} x {span[1]:.2f} x {span[2]:.2f} | "
      f"nodes: {', '.join(n['name'] for n in g['nodes'])}")
