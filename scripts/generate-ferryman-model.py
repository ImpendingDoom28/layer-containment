#!/usr/bin/env python3
# Generates `public/assets/models/ferryman.glb` — the Sector 2 "Ferryman"
# boss model: a machine ferryman that punts across the front. The body is a
# low graphite ferry hull with a rising bow, carrying twin side pontoons with
# indigo energy float strips (the two mirror-symmetric approaches — the
# path-swap cross lands the boss on the mirrored pontoon side), a hooded
# central cabin with an indigo visor (the hooded ferryman silhouette), a tall
# punt-pole rising from the stern with a lantern at its tip (the pole is the
# mechanism that pushes the boat across the front — the visual the path-swap
# ability reads as), and a hover glow keel under the hull.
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

def hexa(node, mat, bot, top):
    cen = [sum(p[k] for p in bot+top)/8 for k in range(3)]
    add_face(node, mat, list(reversed(bot)), cen); add_face(node, mat, list(top), cen)
    for i in range(4):
        j = (i+1) % 4; add_face(node, mat, [bot[i], bot[j], top[j], top[i]], cen)
    return cen

def box(node, mat, x0, x1, y0, y1, z0, z1):
    return hexa(node, mat,
        [(x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1)],
        [(x0,y1,z0),(x1,y1,z0),(x1,y1,z1),(x0,y1,z1)])

def frustumZ(node, mat, x0b, x1b, y0b, y1b, z0, x0t, x1t, y0t, y1t, z1):
    """A tapered square prism along +Z: base square at z0, tip square at z1,
    centered on x/y."""
    bot = [(x0b,y0b,z0),(x1b,y0b,z0),(x1b,y1b,z0),(x0b,y1b,z0)]
    top = [(x0t,y0t,z1),(x1t,y0t,z1),(x1t,y1t,z1),(x0t,y1t,z1)]
    return hexa(node, mat, bot, top)

def frustumY(node, mat, x0b, x1b, z0b, z1b, y0, x0t, x1t, z0t, z1t, y1):
    """A tapered square prism along +Y: base square at y0, tip square at y1,
    centered on x/z (the vertical version of `frustumZ` — the punt-pole)."""
    bot = [(x0b,y0,z0b),(x1b,y0,z0b),(x1b,y0,z1b),(x0b,y0,z1b)]
    top = [(x0t,y1,z0t),(x1t,y1,z0t),(x1t,y1,z1t),(x0t,y1,z1t)]
    return hexa(node, mat, bot, top)

# ---- HULL : the low graphite ferry body with a rising bow ----
# The main hull: a tapered slab, wider at the stern (where the pole and the
# stern castle sit), narrowing toward the bow. y 0.10..0.34.
frustumZ("HULL", "graphite",
    -0.26, 0.26,    # base half-width at the stern (z0)
    0.10, 0.34,     # base y range
    -0.55,          # stern z
    -0.14, 0.14,    # tip half-width at the bow (z1)
    0.14, 0.30,     # tip y range
    0.40)           # bow z
# The prow: a wedge continuing the taper, rising and narrowing to a blunt tip
# (the ferry's bow cutting the front).
frustumZ("HULL", "graphite",
    -0.14, 0.14,    # base half-width (meets the hull bow)
    0.14, 0.30,     # base y range
    0.40,           # base z
    -0.05, 0.05,    # tip half-width
    0.20, 0.36,     # tip y range (rises toward the bow tip)
    0.62)           # tip z
# Stern castle: a raised block at the rear (the pole mounts on it).
box("HULL", "graphite", -0.26, 0.26, 0.10, 0.42, -0.60, -0.55)
# Indigo identity stripes on the deck (the tank type's color — the game
# camera is top-down, so the Ferryman's color reads from above, not from the
# sides). Two segments flanking the hood: the stern deck (castle → hood) and
# the bow deck (hood → prow), each a thin raised strip riding the hull's
# sloping top (the hull deck slopes from y 0.34 at the stern to 0.30 at the
# bow, so the strips step down with it).
box("HULL", "energy", -0.035, 0.035, 0.335, 0.375, -0.55, -0.32)
box("HULL", "energy", -0.035, 0.035, 0.295, 0.335, 0.10, 0.40)

# ---- PONTOONS : the twin side pods — the two mirror-symmetric approaches ----
# Two slender steel pods flanking the hull, each with an indigo energy float
# strip on its outer face. The ferryman's path-swap cross lands it on the
# mirrored pontoon side of the other approach, so the pods read as the two
# fronts it ferries between.
for side in (1, -1):
    x0, x1 = side*0.30, side*0.44
    box("PONTOONS", "steel", min(x0,x1), max(x0,x1), 0.08, 0.22, -0.45, 0.38)
    # Energy float strip on the pontoon's top face (the top-down camera reads
    # the two approaches from above — the strips are the Ferryman's signature
    # indigo from the game camera). The strip sits centered on the pontoon's
    # width, just above its top face (y 0.22).
    fx0, fx1 = side*0.345, side*0.395
    box("PONTOONS", "energy", min(fx0,fx1), max(fx0,fx1), 0.22, 0.245, -0.35, 0.28)
# Cross-beams joining the pods to the hull (fore and aft).
box("PONTOONS", "steel", -0.30, 0.30, 0.14, 0.20, -0.30, -0.24)
box("PONTOONS", "steel", -0.30, 0.30, 0.14, 0.20, 0.18, 0.24)

# ---- HOOD : the hooded cabin — the ferryman's silhouette ----
# A wedge hood tapering toward the front (the hooded figure), with an indigo
# visor strip on its front face and a steel crest ridge on top.
frustumZ("HOOD", "armor",
    -0.20, 0.20,    # base half-width (rear)
    0.34, 0.56,     # base y range
    -0.32,          # base z
    -0.08, 0.08,    # tip half-width (front)
    0.38, 0.50,     # tip y range
    0.10)           # tip z
# Visor: the emissive strip across the hood's front face.
box("HOOD", "energy", -0.10, 0.10, 0.42, 0.47, 0.10, 0.13)
# Crest ridge along the hood's top.
box("HOOD", "steel", -0.02, 0.02, 0.56, 0.60, -0.30, 0.05)
# Beacon: a small emissive crystal on the crest (the Ferryman's mast light —
# visible from the top-down game camera as the boss's indigo signature).
box("HOOD", "energy", -0.03, 0.03, 0.60, 0.66, -0.18, -0.12)

# ---- POLE : the punt-pole — the mechanism that pushes the boat across ----
# A tall vertical staff rising from the stern castle, tapering slightly toward
# its tip. The path-swap telegraph/arrival reads as the ferryman punting the
# boat across the front with this pole.
frustumY("POLE", "steel",
    -0.035, 0.035,  # base half-width (x)
    -0.415, -0.345, # base z range (on the stern castle)
    0.40,           # base y (meets the castle)
    -0.02, 0.02,    # tip half-width (x)
    -0.40, -0.36,   # tip z range
    0.95)           # tip y
# Pole collar: a small steel band where the pole meets the castle.
box("POLE", "steel", -0.05, 0.05, 0.40, 0.44, -0.43, -0.33)

# ---- LANTERN : the ferry light at the pole's tip ----
# A small emissive cube (the lantern) with a cap above it — the light the
# ferryman steers by; the path-swap wind-up ring reads as the lantern flaring.
box("LANTERN", "energy", -0.045, 0.045, 0.95, 1.05, -0.425, -0.335)
box("LANTERN", "armor", -0.055, 0.055, 1.05, 1.08, -0.435, -0.325)

# ---- KEEL : the hover glow under the hull ----
# A thin emissive strip under the hull's belly (the hover light — the ferry
# glides over the board rather than rolling on it).
box("KEEL", "energy", -0.12, 0.12, 0.055, 0.09, -0.45, 0.30)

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
for nm in ["HULL", "PONTOONS", "HOOD", "POLE", "LANTERN", "KEEL"]:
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
