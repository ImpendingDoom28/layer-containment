#!/usr/bin/env python3
# Generates `public/assets/models/ferryman.glb` — the Sector 2 "Ferryman"
# boss model: a machine ferryman that punts across the front. The body is a
# proper ferry boat: a wide shallow hull with vertical gunwale walls, a raised
# prow and a squared stern transom (deliberately NOT the Coil Runner's tapered
# runner slab), a steel deck trimmed with indigo rails (the top-down identity),
# twin side pontoons with indigo float strips (the two mirror-symmetric
# approaches — the path-swap cross lands the boss on the mirrored pontoon
# side), a hooded cabin crouched on the stern deck with an indigo visor (the
# hooded ferryman silhouette), a punt-pole leaning back mid-stroke with its
# lantern overhanging the stern (the pole is the mechanism that pushes the
# boat across the front — the visual the path-swap ability reads as), and a
# hover glow keel under the hull.
#
# The GLB is assembled byte-by-byte in pure Python (math + struct), re-parsed
# in-place as a self-check — the same pipeline as `generate-coil-runner-model.py`,
# `generate-corrupter-model.py` and `generate-phantom-model.py`. The rest
# transform is the raw authoring space: glTF Y-up, ~1 unit = 1 grid cell tall,
# nose along local +Z (the app's `prepareModel` yaws it into the enemy's
# direction of travel and recenters / rescales it).
#
# The scene's root node is named `Enemy_Ferryman_ROOT` — the exact name the
# app's `ModelLoader` extracts from the GLB (the boss's `model` override in the
# level JSON points at it; see `public/configs/levels/level_2.json`).
#
# Run from the repo root: `python3 scripts/generate-ferryman-model.py`.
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
    return cen

def box(node, mat, x0, x1, y0, y1, z0, z1, cuts=1):
    return hexa(node, mat,
        [(x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1)],
        [(x0,y1,z0),(x1,y1,z0),(x1,y1,z1),(x0,y1,z1)], cuts)

def frustumZ(node, mat, x0b, x1b, y0b, y1b, z0, x0t, x1t, y0t, y1t, z1, cuts=1):
    """A tapered square prism along +Z: base square at z0, tip square at z1,
    centered on x/y."""
    bot = [(x0b,y0b,z0),(x1b,y0b,z0),(x1b,y1b,z0),(x0b,y1b,z0)]
    top = [(x0t,y0t,z1),(x1t,y0t,z1),(x1t,y1t,z1),(x0t,y1t,z1)]
    return hexa(node, mat, bot, top, cuts)

def boxSkew(node, mat, x0, x1, y0, y1, z0, z1, slope, cuts=1):
    """A box sheared along Z: every vertex shifts by `slope * (y - y0)`, so a
    tall column leans toward -Z for a negative slope (the leaning punt-pole)."""
    def pt(x, y, z): return (x, y, z + slope * (y - y0))
    bot = [pt(x0,y0,z0), pt(x1,y0,z0), pt(x1,y0,z1), pt(x0,y0,z1)]
    top = [pt(x0,y1,z0), pt(x1,y1,z0), pt(x1,y1,z1), pt(x0,y1,z1)]
    return hexa(node, mat, bot, top, cuts)

# ---- HULL : the ferry boat — a wide shallow hull with vertical sides ----
# Deliberately not a tapered runner slab (that silhouette is the Coil
# Runner's): the hull reads as a boat from the top-down game camera — a flat
# bottom, vertical gunwale walls, a raised pointed prow and a squared stern.
# The flat bottom slab (y 0.08..0.14).
box("HULL", "graphite", -0.34, 0.34, 0.08, 0.14, -0.52, 0.40)
# The side walls rising to the gunwale (y 0.30), full length amidships.
for side in (1, -1):
    x0, x1 = side*0.26, side*0.34
    box("HULL", "graphite", min(x0,x1), max(x0,x1), 0.14, 0.30, -0.52, 0.40)
# The prow: a wedge rising above the gunwale from the hull's nose to a blunt
# tip (the ferry's bow cutting the front), z 0.40..0.58.
frustumZ("HULL", "graphite",
    -0.26, 0.26,    # base half-width (meets the hull nose)
    0.14, 0.30,     # base y range (gunwale height)
    0.40,           # base z
    -0.05, 0.05,    # tip half-width
    0.22, 0.42,     # tip y range (rises toward the prow tip)
    0.58,           # tip z
    2)              # subdivisions (decimation-safe thin wedge)
# The stem post: a thin vertical blade at the prow's tip, topped with an
# emissive cap (the ferry's figurehead light).
box("HULL", "steel", -0.025, 0.025, 0.14, 0.50, 0.54, 0.60, 2)
box("HULL", "energy", -0.03, 0.03, 0.50, 0.545, 0.535, 0.605, 2)
# The stern transom: a squared raised block at the rear (the pole plants on
# the deck just before it).
box("HULL", "graphite", -0.30, 0.30, 0.14, 0.34, -0.58, -0.52, 2)
box("HULL", "energy", -0.24, 0.24, 0.34, 0.355, -0.575, -0.525, 2)

# ---- DECK : the steel deck plate with the indigo trim (top-down identity) ----
# The tank type's color reads from above, so the deck carries the indigo: a
# keel line down the centerline and rails along both gunwale tops.
box("DECK", "steel", -0.26, 0.26, 0.14, 0.165, -0.52, 0.40, 2)
box("DECK", "energy", -0.03, 0.03, 0.165, 0.185, -0.46, 0.36, 2)
for side in (1, -1):
    x0, x1 = side*0.26, side*0.34
    box("DECK", "energy", min(x0,x1), max(x0,x1), 0.30, 0.318, -0.52, 0.40, 2)

# ---- PONTOONS : the twin side floats — the two mirror-symmetric approaches ----
# Two steel floats flanking the hull, each with an indigo energy strip along
# its top. The ferryman's path-swap cross lands it on the mirrored pontoon
# side of the other approach, so the floats read as the two fronts it ferries
# between.
for side in (1, -1):
    cx = side*0.47
    frustumZ("PONTOONS", "steel",
        cx-0.07, cx+0.07,   # base half-width (stern end)
        0.05, 0.20,         # y range
        -0.48,              # base z
        cx-0.045, cx+0.045, # tip half-width (bow end)
        0.06, 0.18,         # tip y range
        0.42,               # tip z
        2)                  # subdivisions (decimation-safe thin float)
    box("PONTOONS", "energy", cx-0.035, cx+0.035, 0.20, 0.225, -0.36, 0.30, 2)
# Cross-beams joining the floats to the hull (fore and aft).
box("PONTOONS", "steel", -0.34, 0.34, 0.09, 0.15, -0.30, -0.24, 2)
box("PONTOONS", "steel", -0.34, 0.34, 0.09, 0.15, 0.16, 0.22, 2)

# ---- HOOD : the hooded cabin — the ferryman's silhouette ----
# A wedge hood crouched on the stern deck, tapering toward the front (the
# hooded figure bent over the pole), with an indigo visor on its front face
# and a steel crest + beacon on top.
frustumZ("HOOD", "armor",
    -0.18, 0.18,    # base half-width (rear)
    0.165, 0.46,    # base y range (sits on the deck)
    -0.36,          # base z
    -0.07, 0.07,    # tip half-width (front)
    0.20, 0.36,     # tip y range
    -0.04,          # tip z
    2)              # subdivisions (decimation-safe thin wedge)
# Visor: the emissive strip across the hood's front face.
box("HOOD", "energy", -0.09, 0.09, 0.24, 0.30, -0.04, -0.01, 2)
# Crest ridge along the hood's top.
box("HOOD", "steel", -0.02, 0.02, 0.46, 0.50, -0.34, -0.10, 2)
# Beacon: a small emissive crystal on the crest (the Ferryman's mast light —
# visible from the top-down game camera as the boss's indigo signature).
box("HOOD", "energy", -0.03, 0.03, 0.50, 0.56, -0.24, -0.18, 2)

# ---- POLE : the punt-pole — leaning back mid-stroke ----
# A tapered staff rising from the stern deck and sheared toward -Z (the
# punting stroke). The path-swap telegraph/arrival reads as the ferryman
# pushing the boat across the front with this pole.
POLE_SLOPE = -0.16   # aft lean: dz per unit of height
boxSkew("POLE", "steel", -0.035, 0.035, 0.16, 0.82, -0.505, -0.435, POLE_SLOPE, 3)
# Pole collar: a small steel band where the pole plants on the deck.
boxSkew("POLE", "steel", -0.05, 0.05, 0.16, 0.21, -0.52, -0.42, POLE_SLOPE, 2)

# ---- LANTERN : the ferry light at the pole's tip ----
# The lantern hangs at the leaning pole's tip, overhanging the stern — the
# light the ferryman steers by; the path-swap wind-up ring reads as the
# lantern flaring.
box("LANTERN", "energy", -0.045, 0.045, 0.82, 0.91, -0.625, -0.535, 2)
box("LANTERN", "armor", -0.055, 0.055, 0.91, 0.94, -0.635, -0.525, 2)

# ---- KEEL : the hover glow under the hull ----
# A thin emissive strip under the hull's belly (the hover light — the ferry
# glides over the board rather than rolling on it).
box("KEEL", "energy", -0.14, 0.14, 0.045, 0.075, -0.44, 0.32, 2)

MATS = [
    {"name": "graphite", "pbrMetallicRoughness": {"baseColorFactor": [0.035, 0.043, 0.047, 1], "metallicFactor": 0.72, "roughnessFactor": 0.38}},
    {"name": "armor", "pbrMetallicRoughness": {"baseColorFactor": [0.009, 0.009, 0.009, 1], "metallicFactor": 0.12, "roughnessFactor": 0.70}},
    {"name": "steel", "pbrMetallicRoughness": {"baseColorFactor": [0.23, 0.27, 0.28, 1], "metallicFactor": 0.78, "roughnessFactor": 0.30}},
    {"name": "energy", "pbrMetallicRoughness": {"baseColorFactor": [0.01, 0.012, 0.03, 1], "metallicFactor": 0.0, "roughnessFactor": 0.6},
     "emissiveFactor": [0.39, 0.40, 0.95], "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": 1.2}}},
]
MI = {m["name"]: i for i, m in enumerate(MATS)}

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
for nm in ["HULL", "DECK", "PONTOONS", "HOOD", "POLE", "LANTERN", "KEEL"]:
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
# The scene root the app's `ModelLoader` extracts by name.
nodes.append({"name": "Enemy_Ferryman_ROOT", "children": list(range(len(nodes))),
    "extras": {"up": "+Y", "forward": "+Z", "gridCell": 1.0}})

gltf = {"asset": {"version": "2.0", "generator": "Layer Containment procedural pipeline"},
        "scene": 0, "scenes": [{"name": "Ferryman", "nodes": [len(nodes)-1]}],
        "nodes": nodes, "meshes": meshes, "materials": MATS, "accessors": accessors, "bufferViews": bufferViews,
        "buffers": [{"byteLength": len(bin_data)}], "extensionsUsed": ["KHR_materials_emissive_strength"]}
jb = json.dumps(gltf, separators=(",", ":")).encode(); jb += b" "*((4-len(jb)%4)%4)
bb = bytes(bin_data) + b"\x00"*((4-len(bin_data)%4)%4)
glb = struct.pack("<III", 0x46546C67, 2, 12+8+len(jb)+8+len(bb))
glb += struct.pack("<II", len(jb), 0x4E4F534A) + jb
glb += struct.pack("<II", len(bb), 0x004E4942) + bb

# ---- write, then self-validate by re-parsing the written file ----
out_path = MODEL_DIR / "ferryman.glb"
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
root_i = by_name["Enemy_Ferryman_ROOT"]
def collect(i, acc):
    for c in g["nodes"][i].get("children", []):
        acc.add(c); collect(c, acc)
subtree = set()
collect(root_i, subtree)
assert len(subtree) == len(g["nodes"]) - 1, "root must hold every part node"

# Whole-model bounds (what `prepareModel` will fit to the body diameter) —
# POSITION accessors only (normals are unit vectors and would inflate the span).
mn = [math.inf]*3; mx = [-math.inf]*3
for i in pos_accessors:
    a = g["accessors"][i]
    for k in range(3):
        mn[k] = min(mn[k], a["min"][k]); mx[k] = max(mx[k], a["max"][k])
span = [mx[k]-mn[k] for k in range(3)]

print(f"ferryman.glb OK — {len(d)} bytes | {tri_total} tris | "
      f"span {span[0]:.2f} x {span[1]:.2f} x {span[2]:.2f} | "
      f"nodes: {', '.join(n['name'] for n in g['nodes'])}")
